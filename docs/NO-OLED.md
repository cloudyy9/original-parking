# ESP32 without the OLED

1. Disconnect power. Remove the damaged display and its wiring. Check the power and ground wiring before reconnecting the board. Follow the 3.3 V sensor checks and direct wiring in [the setup guide](LiveLot-Setup.html), skipping the OLED steps. No I2C pins or display libraries are used.
2. Open firmware/KKTTF_NoOLED/KKTTF_NoOLED.ino in Arduino IDE with Bench.cpp alongside it. Install ESP32Servo, select ESP32 Dev Module and the USB port. Upload with all lanes empty. Keep clear of moving arms.
3. Start Serial Monitor at 115200. With no secrets.h, Wi-Fi stays off. The [free] line repeats every two seconds. The counters start empty on every reset. Clear each active-low beam before testing. Block A entry GPIO 34 for half a second, release, then block A exit GPIO 35. Expect 30, 29, 30 free. An exit at zero occupancy prints [limit]. B uses 36/39, C 32/33 and D 25/26.
4. Each main ultrasonic sensor opens its own servo after three valid readings within 40 cm. Provide a background at 60 cm or farther for clear readings. Zero means no usable echo and will not close an open arm. Main gate activity never changes a zone count.

## Optional Firebase test

Use Node 24 and a trusted private LAN. The bridge accepts unauthenticated HTTP on port 8090. Do not expose it publicly. Connect both devices to the same network, with 2.4 GHz available to the ESP32.

Run npm run bench:firebase from the project root. Use the printed Wi-Fi IPv4 address for PARKING_HOST without a port. Copy secrets.example.h to secrets.h inside KKTTF_NoOLED, fill in Wi-Fi name, password and host, then upload again. Keep the PC running and open the printed Vite URL. Look for HTTP 200 in Serial Monitor and [Firebase] synced in PowerShell. HTTP 200 alone only confirms the PC received the packet.

The PC replaces the latest test snapshot at hostel-parking-f11f3 /gate_events/hardware_test/kkttf-pfi2. This includes the bridge event buffer. Use one board at a time. Only the special bench:firebase dashboard reads it. It does not replace the live lot or insert historical gate records. The last test snapshot remains after shutdown and ages offline. Press Ctrl+C to stop. If Firebase denies writes, keep the rules intact and use npm run bench for LAN-only testing.
