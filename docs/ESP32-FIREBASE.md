# KKTTF hardware preview and data collection

The mall CSV is external reference data. Label it separately in the FYP. A tabletop vehicle run validates wiring and data flow. It cannot establish campus demand or prediction accuracy.

## 1. Board
Follow NO-OLED.md. Disconnect the damaged OLED with power off. Start with empty lanes. Upload KKTTF_NoOLED.ino and check Serial Monitor at 115200. Pass Zone A entry then exit. Free should go from 30 to 29 to 30. A reset clears all counts.

## 2. PC and Firebase
Use Node 24 and a trusted private network with 2.4 GHz for the board. The PC accepts unauthenticated HTTP on port 8090. Never port-forward it. Open PowerShell.

    cd C:\Users\User\Downloads\original-parking
    npm run bench:firebase

Use the Wi-Fi IPv4 address printed there. Copy firmware/KKTTF_NoOLED/secrets.example.h to secrets.h alongside it. Fill PARKING_WIFI, PARKING_PASSWORD and PARKING_HOST (PC IPv4 only). Keep secrets.h private. Upload again. Use the Vite URL printed by this command.

Expect HTTP 200 on Serial Monitor and [Firebase] synced on the PC. Verify the new lastSeen and zone counts at Firebase Console > hostel-parking-f11f3 > Realtime Database > Data > gate_events > hardware_test > kkttf-pfi2. Repeat the A test. A 401 or 403 requires an authorized writer. Do not enable public writes. Use npm run bench for local-only testing.

## 3. Collect history
In a second PowerShell, run the following once. Keep the laptop awake and the bridge running.

    cd C:\Users\User\Downloads\original-parking
    node scripts/record-esp32.mjs

One fresh snapshot per minute is saved under %USERPROFILE%\LiveLot-recordings by MYT date. One recorder only. Stop with Ctrl+C. Keep a log of resets, test passes, manual corrections and outages. Remove duplicate minutes after restarts. Missing minutes are unknown. Validate against manual counts. Do not mix controlled trials, mall data or seeded records with campus observations.

## 4. Hosting preview
Use a project you administer. Preview URLs can be shared and use real backend resources. Check deployed database rules and access to accounts before sharing. The app uses hostel-parking for accounts/calendar and hostel-parking-f11f3 for parking. Review both. Never deploy the current permissive local database.rules.json.

    cd C:\Users\User\Downloads\original-parking
    npm install -g firebase-tools
    firebase login
    firebase projects:list
    $env:VITE_BENCH_FIREBASE='true'
    npm run build -- --mode bridge
    Remove-Item Env:VITE_BENCH_FIREBASE

Only after a successful build and access review, run the following to publish a temporary Hosting preview.

    firebase hosting:channel:deploy esp32-test --project hostel-parking-f11f3 --expires 7d

Keep the bridge running. The hosted frontend does not run Node or power the board. Test with a second device. If Google sign-in is required check the preview domain in the authentication project's authorized domains.

## 5. Production prerequisites
Use an authenticated device or trusted server writer, validate payloads, restrict admin privileges on the backend and disable demo privilege switching in production. Reconcile persistent counts on reboot. Save current readings at /lot with source esp32, updatedAt in epoch milliseconds and zones. Write separate unique sensor events to /gate_events and retain time-stamped history. Verify timestamps, staleness, direction and duplicate suppression. The test bridge does not implement this production feed.

For actual prediction, collect several representative weeks on campus, including weekdays and weekends. Sample on hour boundaries and pair each valid reading only with its exact one-hour future target. Split chronologically by target time and compare against unchanged occupancy and same-hour-last-week. Report error in campus bays. The existing training script is mall-specific and requires adaptation before training on these CSVs.

After production prerequisites, rebuild in regular mode and check that the build succeeds before deploying Hosting only.

    npm run build
    firebase deploy --only hosting --project hostel-parking-f11f3
