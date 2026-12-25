# KKTTF · combined tabletop test

Use a small model car and lightweight model arms only. Keep hands clear.
This is a counting experiment, unsuitable for controlling real traffic. One
presence sensor cannot establish that the path of an arm is safe or prove
that a car went through. Test unloaded first. Secure power before fitting
horns and check that each servo moves freely between the configured angles.

## Check before powering up

These are the pins in your earlier Hostel_Parking_esp sketch, for the
classic ESP32 Dev Module build profile. Check your actual module markings,
pin labels and wiring. GPIO numbers are not physical header positions.

| Location | Entrance | Exit |
|---|---|---|
| A · Front | IR 34 | IR 35 |
| B · West | IR 36 | IR 39 |
| C · Rear | IR 32 | IR 33 |
| D · East | IR 25 | IR 26 |
| Main HC-SR04 | TRIG 27, ECHO 14 | TRIG 4, ECHO 5 |
| Model servo signal | 18 | 19 |
| SSD1306 128×64 | SDA 21 | SCL 22, address 0x3C |

- Use 3.3 V logic on ESP32 inputs and I2C pull-ups. Check IR output levels.
  For both HC-SR04 2020 modules use 3.3 V VCC and common GND. Verify both
  support 3.3 V supply and 3.3 V ECHO logic before wiring ECHO directly to
  GPIO 14 (entry) and 5 (exit) without dividers. Never apply 5 V to a GPIO.
  See [the complete wiring guide](LiveLot-Setup.html) for output and timing checks.
  GPIO 34–39 have no internal pull-ups. The code expects driven active-low
  IR outputs. Open-collector outputs need appropriate external pull-ups.
- GPIO 5 is a boot strapping pin. If startup fails with the exit Echo attached,
  power down and check the board pinout before reassigning it. Check 21/22
  are available on your specific board, especially on PSRAM-equipped modules.
- Use a separate regulated servo supply sized for both motors' stall current
  at their rated voltage. Join signal grounds. Do not power motors from 3V3.
- Point each ultrasonic sensor at a fixed background beyond 60 cm so a clear
  lane produces a valid echo. Put a model target within 40 cm to simulate
  arrival. Adjust NEAR_CM and CLEAR_CM in Bench.cpp after measuring both
  distances. Maintain a gap between thresholds. No echo never means clear.

## Connect

1. Open firmware/KKTTF_Bench/KKTTF_Bench.ino with its adjacent Bench.cpp.
   Select ESP32 Dev Module and the actual USB serial port. The required
   libraries are ESP32Servo, Adafruit SSD1306, GFX and BusIO.
2. Without secrets.h the sketch runs locally. For dashboard testing, copy
   secrets.example.h to secrets.h in that sketch folder, then edit the copy.
   Use a trusted private 2.4 GHz LAN. Set PARKING_HOST to the PC Wi-Fi IPv4
   address from ipconfig, without http:// or a port. Avoid guest/client isolation.
   Never commit passwords. The bridge uses plain HTTP on port 8090, without
   authentication. Keep it off the public Internet.
3. From the repository root in PowerShell run `npm run bench`. It starts
   the bridge and dashboard, and lists PC network addresses. Open the Vite
   URL printed in the terminal. The normal preview on port 4173 is a different build.
4. Clear all lanes, start empty and upload. Open Serial Monitor at 115200.
   Look for HTTP 200 about every two seconds. Check http://127.0.0.1:8090/api/state
   on the PC. The dashboard should say ESP32 · Bench. Profile → Demo switcher
   → Admin Siti → Admin tools gives Status and Reports.
5. Use Ctrl+C in the terminal to stop. Bench traffic stays on the device
   and local bridge. Firebase account features still use the existing project.
   Avoid editing roles or calendar records during hardware testing.

## Run one controlled pass

| Action | Expected result |
|---|---|
| Start empty, both main lanes clear | 120 free, 30 per zone |
| Hold the model at main entry for about 1 s | Entrance arm opens. No change to zone counts |
| Remove target, wait for background echoes and 3 s minimum hold | Arm closes. Main entries +1 |
| Interrupt A entrance for about 0.5 s and release | A 29 free, total 119, A entry +1 |
| Hold beam instead of pulsing | One count only. Beyond 15 s, check Beam held |
| Interrupt A exit and release | A 30 free, total 120, A exit +1 |
| Repeat approach and clearance at main exit | Exit arm cycles, main exits +1 |
| Repeat with B, C and D | Only the selected zone changes |

The OLED shows only four lines of free bays, from A through D. Main gate
activity appears in Serial Monitor and the dashboard. Each servo opens on
the first valid 2-40 cm reading, even on the first approach after boot.

IR inputs are active LOW. Clear each lane for at least 100 ms before the
next car, then block it for at least 25 ms. Use a half-second pass for testing.
A beam blocked at startup must clear first. An exit from an empty zone or
entry into a full zone prints [limit] without logging a false movement.
If the count appears unchanged, check Serial Monitor for simultaneous entry
and exit signals from the same zone. Aim the sensors at separate lanes.

Try simultaneous
movement at two zones. Stop Wi-Fi for 25 s, confirm the stale alert and
continued local counting, then reconnect and check that queued movements
arrive once. Verify invalid echoes keep an open arm from closing.

IR channels cannot prove electrical continuity from one digital level.
No telemetry between passes is expected. A prolonged blocked beam is a
warning, not proof of a fault. Six consecutive invalid ultrasonic readings
mark the echo channel unavailable. Check alignment and background before
assuming a broken module.

## Limits and evidence

- Entry and exit counts are inferred from dedicated lanes. A reversing
  vehicle, pedestrian, or two closely spaced vehicles can cause a miscount.
  Zone totals are clamped to 0–30. Review [check] messages.
- Boot resets zone counters to zero. Start empty after reset. The board
  holds 96 pending events in RAM. Overflow increments dropped/lost. The
  bridge retains the latest 500 events, clearing them on a new board boot
  or bridge restart. Export CSV before resetting. The protocol uses boot
  ID and sequence numbers for retries. Hardware movement is not a session
  identifier and cannot establish individual dwell times.
- Record actual trial results in tests/bench-results.csv. Compare observed
  vs expected counts and note false triggers, missed detections, update
  latency and Wi-Fi recovery. No physical results have been prefilled.

References: [Espressif GPIO](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/peripherals/gpio.html)
and [Adafruit HC-SR04](https://learn.adafruit.com/distance-measurement-ultrasound-hcsr04?view=all).
