// Tabletop positional servos ONLY. Remove horns and disconnect power before wiring.
// Type 1 or 2 to test the corresponding servo with short 50 Hz pulses.
// No automatic movement on boot. No sensors, network, OLED or parking counters.
#include <Arduino.h>
#include <ESP32Servo.h>

Servo motor[2];
constexpr int pin[2]={18,19};
const char *label[2]={"ENTRANCE","EXIT"};
int active=-1;
uint32_t started=0;
int stepIndex=0;
const int pulseUs[]={1500,1250,1750,1500};

void stopSignal(){
  if(active<0)return;
  motor[active].detach();
  Serial.printf("[%s] PWM stopped. Servo power remains on.\n",label[active]);
  active=-1;
}

void setup(){
  Serial.begin(115200);
  delay(500);
  Serial.println("[ServoCheck] Remove horns. Test one servo at a time.");
}

void loop(){
  static uint32_t lastMenu=0;
  if(active<0 && (lastMenu==0 || millis()-lastMenu>=3000)){
    Serial.println("1 = entrance GPIO18 | 2 = exit GPIO19 | x = stop PWM");
    lastMenu=millis();
  }
  if(Serial.available()){
    int c=Serial.read();
    if(c=='x'||c=='X'){stopSignal();return;}
    if(active<0 && (c=='1'||c=='2')){
      int i=c-'1';
      motor[i].setPeriodHertz(50);
      motor[i].attach(pin[i],1000,2000);
      if(!motor[i].attached()){
        Serial.printf("ATTACH FAILED GPIO %d\n",pin[i]);
        return;
      }
      active=i;
      stepIndex=0;
      started=millis();
    }
  }
  if(active>=0 && millis()-started>=uint32_t(stepIndex)*1000U){
    if(stepIndex==4){stopSignal();return;}
    const int us=pulseUs[stepIndex++];
    motor[active].writeMicroseconds(us);
    Serial.printf("[%s] GPIO %d commanded %d us\n",label[active],pin[active],us);
  }
  delay(5);
}
