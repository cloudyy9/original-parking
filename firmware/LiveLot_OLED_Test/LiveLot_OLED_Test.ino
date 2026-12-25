// LiveLot standalone display test. No sensors, motors, network or database.
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

Adafruit_SSD1306 display(128, 64, &Wire, -1);
bool ready = false;
int bays[4] = {30, 30, 30, 30};

void showCounts() {
  if (ready) display.clearDisplay();
  for (int i = 0; i < 4; ++i) {
    char row[16];
    snprintf(row, sizeof(row), "%c: %2d free", 'A' + i, bays[i]);
    Serial.println(row);
    if (ready) {
      display.setCursor(4, 16 * i);
      display.print(row);
    }
  }
  if (ready) display.display();
}

void setup() {
  Serial.begin(115200);
  delay(1000);
  if (Wire.begin(16, 17, 100000)) {
    for (int address = 0x3C; address <= 0x3D; ++address) {
      Wire.beginTransmission(address);
      if (Wire.endTransmission() != 0) continue;
      Serial.printf("I2C device at 0x%02X\n", address);
      ready = display.begin(SSD1306_SWITCHCAPVCC, address, false, false);
      break;
    }
  }
  if (ready) {
    display.setTextColor(SSD1306_WHITE);
    display.setTextSize(2);
    display.setTextWrap(false);
    display.dim(true);
  } else {
    Serial.println("OLED unavailable. Serial-only test.");
  }
  Serial.println("A-D: entry | a-d: exit | R: reset | ?: show");
  showCounts();
}

void loop() {
  if (!Serial.available()) { delay(10); return; }
  int key = Serial.read();
  if (key >= 'A' && key <= 'D') {
    int &n = bays[key - 'A'];
    if (n > 0) --n;
  } else if (key >= 'a' && key <= 'd') {
    int &n = bays[key - 'a'];
    if (n < 30) ++n;
  } else if (key == 'R') {
    for (int &n : bays) n = 30;
  } else if (key != '?') return;
  showCounts();
}
