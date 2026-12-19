// KKTTF model. Network I/O runs independently of the sensor loop.
#include <Arduino.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <Wire.h>
#include <ESP32Servo.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#if __has_include("secrets.h")
#include "secrets.h"
#else
#define PARKING_WIFI ""
#define PARKING_PASSWORD ""
#define PARKING_HOST ""
#endif

namespace {
constexpr int CAP = 30, NEAR_CM = 40, CLEAR_CM = 60;
constexpr int CLOSED_ANGLE = 0, OPEN_ANGLE = 90;
constexpr uint8_t irPins[] = {34,35,36,39,32,33,25,26};
constexpr uint8_t trig[] = {27,4}, echoPin[] = {14,5}, armPin[] = {18,19};
const char *ids[] = {"main","A","B","C","D"};
const char *directions[] = {"entry","exit"};
Adafruit_SSD1306 oled(128,64,&Wire,-1);
bool displayOK = false;
Servo servos[2];
struct Beam {
  bool raw, stable, armed;
  uint32_t changed, last;
} beams[8]{};
struct Lane {
  bool open, armed;
  uint8_t near, clear, misses;
  uint32_t opened;
  int cm;
} lanes[2]{};
struct Event { uint32_t ms, seq; uint8_t gate, dir; };
struct State {
  int counts[4];
  int8_t health[2]; // 0 unknown, 1 returning valid echoes, -1 repeated invalid echoes
  bool stuck[8];
  uint32_t dropped;
} local{}, shared{};
constexpr int DEPTH=96;
Event ring[DEPTH];
uint32_t head=0, tail=0, sequence=0, bootId;
portMUX_TYPE lock=portMUX_INITIALIZER_UNLOCKED;
uint32_t lastScreen, lastPing;
uint8_t nextLane=0;

void movement(int gate,int dir){
  const uint32_t now=millis();
  if(gate){
    int &count=local.counts[gate-1];
    int changed=count+(dir?-1:1);
    if(changed<0 || changed>CAP)Serial.println("[check] count at limit; verify starting occupancy");
    count=constrain(changed,0,CAP);
  }
  portENTER_CRITICAL(&lock);
  if(head-tail<DEPTH){
    ring[head%DEPTH]={now,++sequence,uint8_t(gate),uint8_t(dir)};
    ++head;
  }else ++local.dropped;
  shared=local;
  portEXIT_CRITICAL(&lock);
  Serial.printf("[event] %s %s | A=%d B=%d C=%d D=%d dropped=%lu\n",
    ids[gate],directions[dir],local.counts[0],local.counts[1],local.counts[2],local.counts[3],
    (unsigned long)local.dropped);
}

void sampleIR(uint32_t now){
  for(int i=0;i<8;++i){
    Beam &s=beams[i];
    bool blocked=digitalRead(irPins[i])==LOW;
    if(blocked!=s.raw){s.changed=now;s.raw=blocked;}
    if(now-s.changed<35)continue;
    if(!blocked && now-s.changed>=120)s.armed=true;
    if(s.stable!=blocked){
      s.stable=blocked;
      if(blocked){
        if(s.armed && (!s.last || now-s.last>=900)){movement(1+i/2,i%2);s.last=now;}
        s.armed=false;
      }
    }
    // A held beam may be a stopped car. Never infer a disconnected IR wire.
    local.stuck[i]=blocked && now-s.changed>15000;
  }
}

void ping(int i){
  Lane &s=lanes[i];
  digitalWrite(trig[i],LOW);delayMicroseconds(3);
  digitalWrite(trig[i],HIGH);delayMicroseconds(10);digitalWrite(trig[i],LOW);
  unsigned long us=pulseIn(echoPin[i],HIGH,24000UL);
  uint32_t now=millis();
  s.cm=us/58;
  if(s.cm<2 || s.cm>400){
    s.cm=0;s.near=s.clear=0;
    if(s.misses<6)++s.misses;
    if(s.misses>=6 && local.health[i]!=-1){
      local.health[i]=-1;
      Serial.printf("[echo] main %s unavailable; check reference surface\n",directions[i]);
    }
    return; // A timeout cannot close the arm or confirm a vehicle.
  }
  s.misses=0;local.health[i]=1;
  if(s.cm<=NEAR_CM){s.clear=0;if(s.near<3)++s.near;}
  else if(s.cm>=CLEAR_CM){s.near=0;if(s.clear<3)++s.clear;}
  else{s.clear=s.near=0;}
  if(!s.open && s.clear>=3)s.armed=true;
  if(!s.open && s.armed && s.near>=3){
    servos[i].write(OPEN_ANGLE);
    s.open=true;s.opened=now;s.armed=false;
    Serial.printf("[arm] %s open\n",directions[i]);
  }
  if(s.open && s.clear>=3 && now-s.opened>=3000){
    servos[i].write(CLOSED_ANGLE);
    s.open=false;s.armed=true;
    movement(0,i); // One complete presence/clear cycle; not proof of direction.
  }
}

void screen(){
  int total=0;
  for(int n:local.counts)total+=n;
  if(!displayOK)return;
  oled.clearDisplay();oled.setTextColor(SSD1306_WHITE);oled.setTextSize(1);oled.setCursor(0,0);
  oled.printf("KKTTF  FREE %d/%d\n",4*CAP-total,4*CAP);
  for(int i=0;i<4;++i)oled.printf("%s %2d free  IN:%d OUT:%d\n",ids[i+1],CAP-local.counts[i],
    beams[i*2].stable,beams[i*2+1].stable);
  oled.printf("Gate IN:%d OUT:%d cm\n",lanes[0].cm,lanes[1].cm);
  oled.printf("WiFi %s lost:%lu",WiFi.status()==WL_CONNECTED?"ON":"OFF",(unsigned long)local.dropped);
  oled.display();
}

String packet(const State &st,Event *events,int n,uint32_t uptime){
  String body;body.reserve(3200);
  body="{\"lot\":\"kkttf-pfi2\",\"capacity\":"+String(4*CAP)+",\"uptime_ms\":"+String(uptime);
  body+=",\"bootId\":\""+String(bootId,HEX)+"\",\"zones\":[";
  for(int i=0;i<4;i++){
    if(i)body+=',';
    body+="{\"id\":\""+String(ids[i+1])+"\",\"capacity\":"+String(CAP)+",\"occupied\":"+String(st.counts[i])+"}";
  }
  body+="],\"gates\":{";
  for(int g=0;g<5;++g){
    if(g)body+=',';
    body+="\""+String(ids[g])+"\":{";
    for(int d=0;d<2;++d){
      if(d)body+=',';
      body+="\""+String(directions[d])+"\":{";
      if(!g && st.health[d])body+=st.health[d]>0?"\"online\":true":"\"online\":false";
      if(g && st.stuck[(g-1)*2+d])body+="\"blocked\":true";
      body+='}';
    }
    body+='}';
  }
  body+="},\"events\":[";
  for(int i=0;i<n;i++){
    const Event &e=events[i];
    if(i)body+=',';
    body+="{\"ms\":"+String(e.ms)+",\"seq\":"+String(e.seq)+",\"gateId\":\""+String(ids[e.gate])+"\"";
    if(e.gate)body+=",\"zone\":\""+String(ids[e.gate])+"\"";
    body+=e.dir?",\"dir\":\"o\"}":",\"dir\":\"i\"}";
  }
  body+="]}";
  return body;
}

void network(void*){
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(PARKING_WIFI,PARKING_PASSWORD);
  uint32_t retry=millis();
  for(;;){
    if(WiFi.status()!=WL_CONNECTED){
      if(millis()-retry>=15000){retry=millis();WiFi.reconnect();Serial.println("[wifi] retry");}
      delay(500);continue;
    }
    State snapshot;Event batch[16];int n=0;
    portENTER_CRITICAL(&lock);
    snapshot=shared;
    while(n<16 && tail+n!=head){batch[n]=ring[(tail+n)%DEPTH];++n;}
    portEXIT_CRITICAL(&lock);
    String body=packet(snapshot,batch,n,millis());
    WiFiClient socket;HTTPClient http;
    http.setConnectTimeout(1500);http.setTimeout(2000);
    int code=-1;
    if(http.begin(socket,String("http://")+PARKING_HOST+":8090/api/ingest")){
      http.addHeader("Content-Type","application/json");
      code=http.POST(body);
      if(code==200){
        portENTER_CRITICAL(&lock);tail+=n;portEXIT_CRITICAL(&lock);
      }
      http.end();
    }
    Serial.printf("[bridge] HTTP %d, batch %d, dropped %lu\n",code,n,(unsigned long)snapshot.dropped);
    delay(2000);
  }
}
}

void startBench(){
  Serial.begin(115200);delay(300);
  Serial.println("[KKTTF] BENCH ONLY. Start empty; clear all lanes.");
  bootId=esp_random();
  for(int i=0;i<8;i++){
    pinMode(irPins[i],INPUT);
    beams[i].raw=beams[i].stable=(digitalRead(irPins[i])==LOW);
    beams[i].changed=millis();
  }
  for(int i=0;i<2;i++){
    pinMode(trig[i],OUTPUT);digitalWrite(trig[i],LOW);pinMode(echoPin[i],INPUT);
    servos[i].setPeriodHertz(50);
    servos[i].attach(armPin[i],500,2400);
    servos[i].write(CLOSED_ANGLE);
  }
  Wire.begin(16,17);
  Wire.beginTransmission(0x3C);
  if(Wire.endTransmission()==0)displayOK=oled.begin(SSD1306_SWITCHCAPVCC,0x3C,true,false);
  if(!displayOK)Serial.println("[OLED] 0x3C unavailable; continuing");
  if(strlen(PARKING_WIFI)&&strlen(PARKING_HOST)){
    if(xTaskCreate(network,"bridge",12288,nullptr,1,nullptr)!=pdPASS)
      Serial.println("[bridge] could not start network task");
  }else Serial.println("[wifi] Local only. Configure secrets.h to enable the dashboard.");
}
void pollBench(){
  sampleIR(millis());
  if(millis()-lastPing>=75){
    lastPing=millis();ping(nextLane);nextLane^=1;
    portENTER_CRITICAL(&lock);shared=local;portEXIT_CRITICAL(&lock);
  }
  if(millis()-lastScreen>=400){lastScreen=millis();screen();}
  delay(2);
}
