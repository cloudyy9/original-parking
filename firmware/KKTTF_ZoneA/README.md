# LiveLot Zone A offline tabletop test

Open KKTTF_ZoneA.ino in Arduino IDE. Select ESP32 Dev Module (classic ESP32) and the board's current COM port. Install ESP32Servo, Adafruit SSD1306, Adafruit GFX Library and Adafruit BusIO. No network, secrets file or other zones are required.

## Pin map

| Device | Entrance | Exit |
|---|---|---|
| Main gate ultrasonic TRIG | GPIO 27 | GPIO 4 |
| Main gate ultrasonic ECHO | GPIO 14 | GPIO 5 |
| Main gate servo signal | GPIO 18 | GPIO 19 |
| Zone A IR OUT (active LOW) | GPIO 34 | GPIO 35 |

OLED: SSD1306 I2C 128x64, SDA 21, SCL 22, address 0x3C or 0x3D. Use a 3.3 V compatible module. Confirm VCC and GND labels before powering.

Use the power instructions in docs/LiveLot-Setup.pdf. Disconnect all power before rewiring. Both ultrasonic modules must support 3.3 V supply and 3.3 V ECHO for direct wiring. Never apply 5 V to GPIO. IR inputs need driven signals or appropriate external pull-ups to 3.3 V. Connect all grounds together. Supply servos separately at their rated voltage and current. Test with horns detached before fitting lightweight barriers. Tabletop only.

## Test the physical route

The main gate and Zone A are separate locations. Ultrasonic readings operate the gate servos independently of IR. Only Zone A IR changes the OLED count. The sketch has no vehicle tracking or required order between locations.

1. Clear both Zone A beams, start empty and upload. Open Serial Monitor at 115200. The OLED starts at 30 free. Reset clears the count.
2. Main entrance only. Place a model target 15-20 cm from the entry ultrasonic sensor. Expect GPIO 18 OPEN. Leave both IR sensors untouched. The OLED stays at 30.
3. Remove the target. Use a flat background about 80 cm away. The gate can close after at least 3 seconds open and three clear readings of 60 cm or more. Missing echoes keep an open gate open.
4. Zone A entrance. With both gates closed, interrupt GPIO 34 for half a second. The OLED changes from 30 to 29. Release for at least 100 ms. Neither servo moves.
5. Zone A exit. Interrupt GPIO 35 and release. The OLED changes from 29 to 30. Neither servo moves.
6. Main exit only. Bring a target within 15-20 cm of the exit ultrasonic sensor. Expect GPIO 19 OPEN. The OLED stays at 30.

Each main sensor is sampled at least 200 ms apart. A valid 2-40 cm reading commands 90 degrees. A zero distance means no valid echo. OPEN indicates a command, not confirmation of movement. Test with horns removed first.
