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
bool displayOK = false, displayDirty = true;
Servo servos[2];
struct Beam {
  bool raw, stable, armed;
  uint32_t changed;
} beams[8]{};
struct Lane {
  bool open;
  uint8_t clear, misses;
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
// Both HC-SR04 (2020) modules: wire VCC to 3V3, common GND.
// Direct ECHO requires confirmed 3.3 V logic. Firmware cannot set VCC.
// Stagger pings to avoid simultaneous bursts and never catch up after a delay.
constexpr uint32_t SENSOR_PERIOD_US = 200000UL;
constexpr uint32_t PING_GAP_US = SENSOR_PERIOD_US / 2;
uint32_t lastTriggerUs = 0;
uint8_t nextLane=0;

void movement(int gate,int dir){
  const uint32_t now=millis();
  if(gate){
    int &count=local.counts[gate-1];
    int changed=count+(dir?-1:1);
    if(changed<0 || changed>CAP){
      Serial.printf("[limit] %s %s ignored, %d free\n",ids[gate],directions[dir],CAP-count);
      return;
    }
    count=changed;
    displayDirty=true;
  }
  portENTER_CRITICAL(&lock);
  if(head-tail<DEPTH){
    ring[head%DEPTH]={now,++sequence,uint8_t(gate),uint8_t(dir)};
    ++head;
  }else ++local.dropped;
  shared=local;
  portEXIT_CRITICAL(&lock);
  Serial.printf("[event] %s %s | free A=%d B=%d C=%d D=%d dropped=%lu\n",
    ids[gate],directions[dir],CAP-local.counts[0],CAP-local.counts[1],CAP-local.counts[2],CAP-local.counts[3],
    (unsigned long)local.dropped);
}

void sampleIR(uint32_t now){
  for(int i=0;i<8;++i){
    Beam &s=beams[i];
    bool blocked=digitalRead(irPins[i])==LOW;
    if(blocked!=s.raw){s.changed=now;s.raw=blocked;}
    if(now-s.changed < (blocked ? 25U : 100U))continue;
    if(!blocked){
      s.stable=false;
      s.armed=true;
    }else if(!s.stable){
      s.stable=true;
      if(s.armed)movement(1+i/2,i%2);
      else Serial.printf("[IR] GPIO %d needs a clear lane first\n",irPins[i]);
      s.armed=false;
    }
    // A held beam may be a stopped car. Never infer a disconnected IR wire.
    local.stuck[i]=blocked && now-s.changed>15000;
  }
}

void ping(int i){
  Lane &s=lanes[i];
  digitalWrite(trig[i],LOW);delayMicroseconds(3);
  digitalWrite(trig[i],HIGH);delayMicroseconds(10);digitalWrite(trig[i],LOW);
  lastTriggerUs=micros();
  unsigned long us=pulseIn(echoPin[i],HIGH,24000UL);
  uint32_t now=millis();
  s.cm=us/58;
  if(s.cm<2 || s.cm>400){
    s.cm=0;s.clear=0;
    if(s.misses<6)++s.misses;
    if(s.misses>=6 && local.health[i]!=-1){
      local.health[i]=-1;
      Serial.printf("[echo] main %s unavailable; check reference surface\n",directions[i]);
    }
    return; // A timeout cannot close the arm or confirm a vehicle.
  }
  s.misses=0;local.health[i]=1;
  // Only this lane's ultrasonic reading can operate its matching arm.
  if(s.cm>=CLEAR_CM){if(s.clear<3)++s.clear;}
  else s.clear=0;
  if(!servos[i].attached())return;
  if(!s.open && s.cm<=NEAR_CM){
    servos[i].write(OPEN_ANGLE);
    s.open=true;s.opened=now;
    Serial.printf("[arm] %s %d cm -> GPIO %d OPEN %d deg\n",directions[i],s.cm,armPin[i],OPEN_ANGLE);
  }
  if(s.open && s.clear>=3 && now-s.opened>=3000){
    servos[i].write(CLOSED_ANGLE);
    s.open=false;
    Serial.printf("[arm] %s %d cm -> GPIO %d CLOSE %d deg\n",directions[i],s.cm,armPin[i],CLOSED_ANGLE);
    movement(0,i); // One complete presence/clear cycle; not proof of direction.
  }
}

void screen(){
  if(!displayOK || !displayDirty)return;
  oled.clearDisplay();
  oled.setTextColor(SSD1306_WHITE);
  oled.setTextWrap(false);
  oled.setTextSize(2);
  for(int i=0;i<4;++i){
    oled.setCursor(4,16*i);
    oled.printf("%s: %2d free",ids[i+1],CAP-local.counts[i]);
  }
  oled.display();
  displayDirty=false;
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
    // Send new movements promptly while keeping a two-second idle heartbeat.
    if(code!=200){delay(2000);continue;}
    for(int tick=0;tick<20;++tick){
      delay(100);
      portENTER_CRITICAL(&lock);
      bool pending=head!=tail;
      portEXIT_CRITICAL(&lock);
      if(pending)break;
    }
  }
}
}

void startBench(){
  Serial.begin(115200);delay(300);
  Serial.println("[KKTTF] BENCH ONLY. Start empty; clear all lanes.");
  Serial.printf("[HC-SR04] Entry GPIO 27/14, exit 4/5 | %lu ms minimum per sensor\n", (unsigned long)(SENSOR_PERIOD_US/1000));
  bootId=esp_random();
  for(int i=0;i<8;i++){
    pinMode(irPins[i],INPUT);
    beams[i].raw=beams[i].stable=(digitalRead(irPins[i])==LOW);
    beams[i].changed=millis();
    if(beams[i].raw)Serial.printf("[IR] %s %s GPIO %d blocked at startup, clear first\n",
      ids[1+i/2],directions[i%2],irPins[i]);
  }
  for(int i=0;i<2;i++){
    pinMode(trig[i],OUTPUT);digitalWrite(trig[i],LOW);pinMode(echoPin[i],INPUT);
    servos[i].setPeriodHertz(50);
    servos[i].attach(armPin[i],500,2400);
    if(servos[i].attached())servos[i].write(CLOSED_ANGLE);
    Serial.printf("[gate] %s TRIG %d ECHO %d -> servo GPIO %d %s\n",
      directions[i],trig[i],echoPin[i],armPin[i],servos[i].attached()?"ready":"ATTACH FAILED");
  }
  Wire.begin(21,22); // OLED SDA, SCL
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
  if(uint32_t(micros()-lastTriggerUs)>=PING_GAP_US){
    ping(nextLane);nextLane^=1;
    portENTER_CRITICAL(&lock);shared=local;portEXIT_CRITICAL(&lock);
  }
  screen();
  static uint32_t lastStatus=0;
  const uint32_t now=millis();
  if(now-lastStatus>=2000U){
    lastStatus=now;
    Serial.printf("[KKTTF %lus] Free A=%d B=%d C=%d D=%d | OLED=%s | WiFi=%s\n",
      (unsigned long)(now/1000),CAP-local.counts[0],CAP-local.counts[1],
      CAP-local.counts[2],CAP-local.counts[3],displayOK?"ready":"missing",
      !strlen(PARKING_WIFI)||!strlen(PARKING_HOST)?"disabled":
      (WiFi.status()==WL_CONNECTED?"connected":"offline"));
    Serial.printf("[IR entry/exit] A=%d/%d B=%d/%d C=%d/%d D=%d/%d (1=blocked)\n",
      beams[0].stable,beams[1].stable,beams[2].stable,beams[3].stable,
      beams[4].stable,beams[5].stable,beams[6].stable,beams[7].stable);
    Serial.printf("[Gate] Entry=%d cm (%s) Exit=%d cm (%s) | 0=no echo\n",
      lanes[0].cm,!servos[0].attached()?"attach failed":lanes[0].open?"open":"closed",
      lanes[1].cm,!servos[1].attached()?"attach failed":lanes[1].open?"open":"closed");
  }
  delay(2);
}
