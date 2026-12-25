// LiveLot Zone A - 1 Servo, 1 Ultrasonic, 2 IR, 1 OLED + Bridge sync
#include <Arduino.h>
#include <Wire.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <ESP32Servo.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>

// Isi jika mahu hantar ke bridge; biarkan kosong untuk offline sahaja
const char* WIFI_SSID = "";
const char* WIFI_PASS = "";
const char* BRIDGE_URL = "http://192.168.1.100:8090/api/state";

constexpr int CAPACITY = 30;
constexpr int CLOSED_DEG = 0;
constexpr int OPEN_DEG = 90;
constexpr int NEAR_CM = 40;
constexpr int CLEAR_CM = 60;
constexpr uint32_t HOLD_MS = 3000U;
constexpr uint32_t PING_MS = 120U;
constexpr uint32_t SEND_MS = 2000U;

// Pinout (1 Servo, 1 Ultrasonic, 2 IR, 1 OLED)
constexpr uint8_t IR_IN_PIN    = 34;   // active LOW, 3.3V
constexpr uint8_t IR_OUT_PIN   = 35;   // active LOW, 3.3V
constexpr uint8_t TRIG_PIN     = 27;
constexpr uint8_t ECHO_PIN     = 14;   // wajib divider 3.3V
constexpr uint8_t SERVO_PIN    = 18;
constexpr uint8_t OLED_SDA     = 21;
constexpr uint8_t OLED_SCL     = 22;

Servo gateServo;
Adafruit_SSD1306 oled(128, 64, &Wire, -1);

bool oledReady = false;
bool oledDirty = true;

int inside = 0;
int entryTotal = 0;
int exitTotal = 0;
uint32_t seqNo = 0;

bool irRaw[2] = {false, false};
bool irArmed[2] = {false, false};
uint32_t irChangedMs[2] = {0, 0};

bool gateOpen = false;
uint32_t gateOpenedMs = 0;
int distanceCm = 0;
int clearStreak = 0;

uint32_t lastPingMs = 0;
uint32_t lastPrintMs = 0;
uint32_t lastSendMs = 0;
uint32_t lastWifiRetryMs = 0;

int readDistanceCm() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(3);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);

  unsigned long duration = pulseIn(ECHO_PIN, HIGH, 24000UL);
  if (duration == 0) return -1;
  int cm = static_cast<int>(duration / 58UL);
  return (cm >= 2 && cm <= 400) ? cm : -1;
}

void updateGate(uint32_t now) {
  int cm = readDistanceCm();
  if (cm < 0) {
    distanceCm = 0;
    clearStreak = 0;
    return;
  }

  distanceCm = cm;
  if (cm >= CLEAR_CM) {
    if (clearStreak < 3) clearStreak++;
  } else {
    clearStreak = 0;
  }

  if (!gateServo.attached()) return;

  if (!gateOpen && cm <= NEAR_CM) {
    gateServo.write(OPEN_DEG);
    gateOpen = true;
    gateOpenedMs = now;
    Serial.printf("[Gate] OPEN (%d deg) at %d cm\n", OPEN_DEG, cm);
  } else if (gateOpen && clearStreak >= 3 && (now - gateOpenedMs >= HOLD_MS)) {
    gateServo.write(CLOSED_DEG);
    gateOpen = false;
    Serial.printf("[Gate] CLOSED (%d deg)\n", CLOSED_DEG);
  }
}

bool detectCrossing(int idx, bool blocked, uint32_t now) {
  if (irRaw[idx] != blocked) {
    irRaw[idx] = blocked;
    irChangedMs[idx] = now;
  }
  if (!blocked) {
    if (now - irChangedMs[idx] >= 100U) irArmed[idx] = true;
    return false;
  }
  if (!irArmed[idx] || (now - irChangedMs[idx] < 25U)) return false;
  irArmed[idx] = false;
  return true;
}

void updateZoneCount(bool entryHit, bool exitHit) {
  if (!entryHit && !exitHit) return;

  int nextInside = inside + (entryHit ? 1 : 0) - (exitHit ? 1 : 0);
  if (nextInside < 0 || nextInside > CAPACITY) {
    Serial.println("[IR] Kiraan diabaikan (had kapasiti 0..30)");
    return;
  }

  if (entryHit) entryTotal++;
  if (exitHit) exitTotal++;
  inside = nextInside;
  oledDirty = true;

  Serial.printf("[IR] Zone A available: %d/%d (In:%d Out:%d)\n",
                CAPACITY - inside, CAPACITY, entryTotal, exitTotal);
}

void renderOled() {
  if (!oledReady || !oledDirty) return;

  int available = CAPACITY - inside;
  oled.clearDisplay();
  oled.setTextColor(SSD1306_WHITE);
  oled.setTextSize(2);
  oled.setCursor(28, 0);
  oled.print("ZONE A");

  oled.setTextSize(3);
  oled.setCursor(46, 20);
  oled.printf("%2d", available);

  oled.setTextSize(1);
  oled.setCursor(16, 52);
  oled.printf("AVAILABLE / %d", CAPACITY);
  oled.display();
  oledDirty = false;
}

void ensureWifi(uint32_t now) {
  if (strlen(WIFI_SSID) == 0) return;
  if (WiFi.status() == WL_CONNECTED) return;
  if (now - lastWifiRetryMs >= 5000U) {
    lastWifiRetryMs = now;
    WiFi.begin(WIFI_SSID, WIFI_PASS);
  }
}

void pushToBridge() {
  if (strlen(WIFI_SSID) == 0 || WiFi.status() != WL_CONNECTED) return;

  int available = CAPACITY - inside;
  String body = "{\"zone\":\"A\",\"capacity\":" + String(CAPACITY) +
                ",\"occupied\":" + String(inside) +
                ",\"available\":" + String(available) +
                ",\"entries\":" + String(entryTotal) +
                ",\"exits\":" + String(exitTotal) +
                ",\"gateOpen\":" + String(gateOpen ? "true" : "false") +
                ",\"oledReady\":" + String(oledReady ? "true" : "false") +
                ",\"seq\":" + String(++seqNo) + "}";

  HTTPClient http;
  http.begin(BRIDGE_URL);
  http.addHeader("Content-Type", "application/json");
  http.setTimeout(1500);
  int code = http.POST(body);
  Serial.printf("[Bridge] POST %d | seq=%lu | avail=%d\n", code, seqNo, available);
  http.end();
}

void setup() {
  Serial.begin(115200);
  delay(300);

  pinMode(IR_IN_PIN, INPUT);
  pinMode(IR_OUT_PIN, INPUT);
  pinMode(TRIG_PIN, OUTPUT);
  digitalWrite(TRIG_PIN, LOW);
  pinMode(ECHO_PIN, INPUT);

  gateServo.setPeriodHertz(50);
  gateServo.attach(SERVO_PIN, 500, 2400);
  if (gateServo.attached()) {
    gateServo.write(CLOSED_DEG);
  } else {
    Serial.println("[Gate] Servo attach gagal");
  }

  uint32_t t0 = millis();
  irRaw[0] = (digitalRead(IR_IN_PIN) == LOW);
  irRaw[1] = (digitalRead(IR_OUT_PIN) == LOW);
  irChangedMs[0] = t0;
  irChangedMs[1] = t0;

  Wire.begin(OLED_SDA, OLED_SCL);
  for (uint8_t addr = 0x3C; addr <= 0x3D && !oledReady; addr++) {
    Wire.beginTransmission(addr);
    if (Wire.endTransmission() == 0) {
      oledReady = oled.begin(SSD1306_SWITCHCAPVCC, addr, true, false);
      if (oledReady) Serial.printf("[OLED] Sedia di 0x%02X\n", addr);
    }
  }
  if (!oledReady) {
    Serial.println("[OLED] Tidak dikesan pada SDA 21 / SCL 22 (teruskan tanpa OLED)");
  }
  renderOled();

  if (strlen(WIFI_SSID) > 0) {
    WiFi.mode(WIFI_STA);
    WiFi.begin(WIFI_SSID, WIFI_PASS);
    lastWifiRetryMs = millis();
  }
}

void loop() {
  uint32_t now = millis();

  ensureWifi(now);

  bool entryHit = detectCrossing(0, digitalRead(IR_IN_PIN) == LOW, now);
  bool exitHit  = detectCrossing(1, digitalRead(IR_OUT_PIN) == LOW, now);
  updateZoneCount(entryHit, exitHit);

  if (now - lastPingMs >= PING_MS) {
    lastPingMs = now;
    updateGate(now);
  }

  renderOled();

  if (now - lastSendMs >= SEND_MS) {
    lastSendMs = now;
    pushToBridge();
  }

  if (now - lastPrintMs >= 1000U) {
    lastPrintMs = now;
    Serial.printf("[Zone A] Free %d/%d | In:%d Out:%d | Dist:%dcm | Gate:%s\n",
                  CAPACITY - inside, CAPACITY, entryTotal, exitTotal,
                  distanceCm, gateOpen ? "OPEN" : "CLOSED");
  }
}