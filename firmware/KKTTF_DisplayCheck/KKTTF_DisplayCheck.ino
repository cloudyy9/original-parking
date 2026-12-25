#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
Adafruit_SSD1306 display(128,64,&Wire,-1);
void setup(){
  Serial.begin(115200);
  delay(1000);
  Wire.begin(21,22); // OLED SDA, SCL
  for(int addr : {0x3C,0x3D}){
    Wire.beginTransmission(addr);
    if(Wire.endTransmission()!=0)continue;
    Serial.printf("Device responds at 0x%02X\n",addr);
    if(!display.begin(SSD1306_SWITCHCAPVCC,addr,true,false)){
      Serial.println("Display initialization failed");return;
    }
    display.clearDisplay();
    display.setTextColor(SSD1306_WHITE);
    display.setTextSize(2);
    display.setCursor(0,4);
    display.println("LiveLot");
    display.println("OLED test");
    display.printf("I2C 0x%02X",addr);
    display.display();return;
  }
  Serial.println("No OLED at 0x3C or 0x3D. Power off and verify wiring.");
}
void loop(){delay(1000);}
