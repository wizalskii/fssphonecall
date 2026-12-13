# vFSS Cockpit Companion 0.1.0

Standalone developer preview for a future Windows desktop and MSFS 2024 integration.

## Try the preview

Extract the zip. Double-click **Open cockpit.html** in Edge. No installation, account, Node, network, microphone or simulator is needed. Select Dial or Incoming and try answer, mute, hold and end. The display reads the actual compiled WASM through a local simulation of the MSFS message bus. The timer and test controls are simulated.

## What works today

The WASM validates call status and forwards it to a panel listener. The desktop adapter reads the existing pilot state and encodes only phase, mute and hold. The existing released desktop app has no publisher yet. Running this preview beside it will not mirror real calls.

The Community folder is an experimental module layout for SDK testing. It contains no visible aircraft gauge or toolbar. It has not been loaded in MSFS. Leave it out of your everyday simulator until validated. For an isolated simulator test, with the sim closed, copy only Community/vfss-cockpit into the test profile's Community folder. Check the WASM load log and registration in DevMode. To undo, close the sim and remove that one added folder.

## Future integration

1. In the Tauri desktop pilot view, use connectPilot from integration/pilot.mjs once per mounted, opted-in pilot. Call update with the current usePilotCall result when phase, connectivity, mute or hold changes. Call stop on sign-out and unmount. The publisher sends a one-second heartbeat. Keep all calls, audio, permissions and login in the desktop app.
2. Implement the future publish_pilot_status Tauri command, restricted to the trusted pilot webview. The command should validate the three ASCII bytes and pass only that frame to the native SimConnect thread. Use integration/SimConnectPublisher.hpp with an open SimConnect handle and the installed MSFS 2024 SDK's WASM-only broadcast target. The SDK and SimConnect runtime are not bundled. Test reconnects and keep phone operation independent of simulator availability.
3. The native sender emits VFSS_DESKTOP_V1. The WASM forwards valid frames to VFSS_PANEL_V1 for JS instruments. Subscribe a future gauge to that event and pass the string to watchPanel(render).receive. Stop the watchdog on teardown. Stale data clears after 3.5 seconds. Treat bus data as advisory. Never use it to authorize actions or toggle a mic.
4. Confirm the host import names, memory allocation, callback ABI, package mounting, delivery and cleanup against the installed SDK before release. The current module assumes synchronous callbacks and one small inbound buffer. Neither the C++ adapter nor a real desktop-to-simulator session has been tested.

## Frame format

Three ASCII digits with an optional trailing NUL. Phase digit in order from 0 through 9 is offline, idle, requesting-mic, dialing, ringing, incoming, answering, connecting, connected, ended. Second digit means muted and third means held. Flags are 0 or 1 and may be set only when connected. For example 810 is connected and muted. No tokens, call IDs, pilot identifiers, contact data or audio belong on this bus.

## Rebuild

Use Node 22 and run npm ci, npm run build, then npm test. The only development package is wabt for compiling src/bridge.wat. The zip omits node_modules. The offline preview embeds the resulting module and adapter directly.

SDK references
- [Standalone WASM](https://docs.flightsimulator.com/msfs2024/retail/programming-apis/wasm/webassembly/)
- [CommBus](https://docs.flightsimulator.com/msfs2024/retail/programming-apis/wasm/communication-api/communication-api/)
- [SimConnect broadcast](https://docs.flightsimulator.com/msfs2024/retail/programming-apis/simconnect/api-reference/communication/simconnect_callcommbusevent/)

