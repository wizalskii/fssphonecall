# Experimental MSFS 2024 phone toolbar

This is developer source. Keep simulator tests in an isolated profile. Nothing here auto-installs. Ordinary desktop builds work without the SDK and report the simulator link as unavailable.

1. Extract [cockpit-v0.1.0](https://github.com/wizalskii/fssphonecall/releases/tag/cockpit-v0.1.0) and use its Community/vfss-cockpit WASM package. This toolbar expects that separate module. Verify its load in DevMode.
2. With the Windows MSFS 2024 SDK and MSVC installed, set VFSS_SIMCONNECT for the build process to the SimConnect SDK folder with include/SimConnect.h and lib/SimConnect.lib. Build the desktop project normally. The build checks the header for the WASM broadcast enum. Check SDK symbol names and library placement for your installed version. Use a client built from this branch.
3. Build Phone.xml with the SDK Package Tool. With the simulator closed, add the resulting vfss-toolbar package alongside vfss-cockpit in the test Community directory. Never overwrite an existing package. To roll back, close the simulator and remove only those test additions.
4. Enable MSFS link in Settings → Phones and alerts, optionally select Simulator lighting, then open the pilot phone and the vFSS toolbar. The bridge sends phase, mute and hold once a second and reads time of day. The panel should clear after 3.5 seconds without a valid frame. Test reconnect, mute, hold and hang-up. Audio stays in the desktop app. The panel cannot control a call.
5. From the repository root, run `node simulator/test.mjs PATH_TO_vfss-cockpit.wasm` for an offline check. It uses a simulated message bus. The SDK build, toolbar mounting, simulator time and native event delivery are unverified.

References include the [SimConnect broadcast API](https://docs.flightsimulator.com/msfs2024/retail/programming-apis/simconnect/api-reference/communication/simconnect_callcommbusevent/), [JS communication API](https://docs.flightsimulator.com/msfs2024/retail/programming-apis/javascript/communication-api/) and [toolbar package structure](https://github.com/spit40/msfs_spit40_ebag/tree/main/ebag/Build).
