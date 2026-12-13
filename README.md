# vFSS Phone

**Beta: for testing only**

vFSS Phone is a web-based Flight Service Station (FSS) phone for VATSIM, built for the Salt Lake City ARTCC (ZLC). Pilots can call controllers and talk to them, mainly to get IFR clearances.

**There's nothing to install.** Open the website in a browser, sign in with VATSIM and allow microphone access.

[Open the web app](https://client.virtualfssphone.cc)

## Current features

- Sign in with VATSIM
- **Only S1 and above can be controllers.** The server enforces this. Any VATSIM user who can sign in can use the pilot phone.
- **Pilots use a cell phone:** open Contacts, choose a signed-on controller and call. There's no callsign to enter, and availability isn't shown. Controllers can take waiting calls until their lines are full.
- **Controllers use a desk phone:** enter a position to go online. The phone rings for incoming calls, and no frequency is needed.
- **CID-only caller ID:** controllers see the pilot's VATSIM CID, not their name. It comes from their login, so it can't be typed in.
- Two-way browser audio using WebRTC, like a normal phone call, with Mute on both phones
- Calls use the microphone and speaker chosen in Settings. If the browser doesn't support choosing a speaker, they use the default one.
- Works on computer and phone screens, with light and dark themes

> **Your mic stays on during a call unless you mute it, even if you switch to another window.** Mute before transmitting in your flight simulator, or the other person will hear you. We recommend using a headset.

### Phone controls

Open **Settings → Phones and alerts**. Change the pilot cockpit, finish, wallpaper, controller desk, lighting, LCD, key clicks, ringtone, volume or output. The C172 has separate day and night scenes. Auto switches at 07:00 and 19:00 local time. Other aircraft use a daytime tint. The microphone test measures three seconds locally and can play the sample back. If a headset disconnects during a call, recovery can use the system default microphone and speaker. Mute and hold still apply.

- On the pilot phone, open **Contacts**, choose a position and tap **call**. Missed-call notices open Contacts. The lock screen is visual only. Tap the green timer to minimize or restore a connected call.
- On the controller phone, **DND** declines new incoming calls until disabled or signed off. Current lines stay connected. Flashing red means incoming, flashing green means held, and steady green means connected. Use Recents for callbacks. History stays in memory and lists the most recent call per CID.
- Turn on **Call statistics** to see round-trip time and cumulative incoming packet loss where the browser reports them. System alerts and keyboard controls are opt-in. Use Ctrl + Shift + F7 to answer, F8 to toggle mute, and F9 to end the selected call, holding Ctrl + Shift for all three. Assign the same combinations to Stream Deck hotkey actions. The browser must be focused. The updated Windows desktop build can register these keys globally while the phone is open.
- In the updated desktop build, **Pin mini phone** keeps a smaller window on top. Restore it before leaving if you want to keep your normal size. See [experimental MSFS setup](simulator/README.md) for the optional read-only toolbar.

Pilots hear a telephone-filtered version of [Cisco Default Hold Music](https://www.youtube.com/watch?v=nLpm4aysr8I) until the controller resumes or ends the call. If playback fails, the original vFSS tune takes over. The recording is third-party material excluded from the code license.

### Future idea — pilot Phone app

If vFSS adds internal extensions, a separate Phone app could offer a keypad, favorites and recent calls. Keep Contacts available for direct calls by position.

At controller sign-on, the server could assign a unique **five-digit vFSS extension** such as **48217**. Five digits help distinguish it from a public phone number. Eight digits are another option if more capacity is needed. Show the extension on the controller display and contact card. Route it only inside vFSS, apply existing call permissions, and expire it at sign-off. Confirm the current position before redialing a reassigned extension. Never open a device dialer or use real telephone numbers.

### Current limitations

- Ratings are checked when a controller goes online, but not again while they stay connected.
- If the WebSocket connection drops, the call ends and can't be resumed.
- Mute works only on the phone page. There's no mute key that works while your flight simulator is in focus.
- The desk phone has one line. Its keypad plays tones but doesn't dial.
- The Tauri desktop app in `desktop/` loads the website in its own window. Push-to-talk isn't built in it yet.

## How it works

1. A controller enters a position and goes online.
2. A pilot chooses that position in Contacts and calls.
3. While the phone rings, the controller browser requests relay credentials. It waits for Answer before opening the microphone.
4. After the call is established, the browsers connect through the configured Cloudflare Realtime SFU or use a direct connection with TURN relay support.

| Part | Technology |
|---|---|
| Web app | React, TypeScript, Vite, Tailwind CSS |
| Backend | Cloudflare Workers and Durable Objects |
| Call setup | WebSockets |
| Audio | WebRTC with Cloudflare STUN/TURN |
| Sign-in | VATSIM Connect |

```text
client/      Web app
worker/      Cloudflare backend
shared/      Shared types
desktop/     Tauri desktop app (loads the website)
homepage/    Project website
```

Express, Socket.IO and Railway are no longer used. Some old Railway files are still in the repo.

## Roadmap

These items are **planned and not built yet**, unless marked as built.

### 1. Enforce controller ratings

**Built:** the server only lets users rated S1 or above go online as controllers. Suspended, inactive, OBS, missing and unknown ratings are refused.

We still need to decide whether to add rules for specific positions, ZLC roster membership, facility approval or an active VATSIM connection.

### 2. Fix WebSocket errors

**Built:** the app detects dead connections, waits longer between failed reconnects, and asks users to sign in if their login has expired. The server removes dead connections, ignores incomplete messages, and cleans up broken calls after a restart.

**Still planned:** give users a short time to rejoin a dropped call, and add call timeouts. We also need to test on real networks.

### 3. Improve the website

- Make it easier to mute while using a flight simulator, including by taking calls on a phone or tablet beside it
- Let users test their audio before a call
- Improve sign-in security, accessibility and support for different browsers and mobile devices
- Hide or clearly label unavailable desktop downloads

Web pages can't reliably provide a mute or push-to-talk key that works across the whole system.

### 4. Improve voice calls (VoIP)

The website already uses **WebRTC**, a form of VoIP that works in the browser. We'll improve and test it first, including the TURN relay used when browsers can't connect directly. **This doesn't require renting a voice server.**

If WebRTC isn't reliable enough, we'll test **LiveKit** next. It's open source and works in browsers, but needs LiveKit Cloud or a separate media server. Asterisk, FreeSWITCH and Mumble are other open-source options, but they would add more complexity. **We haven't chosen a new voice system**, and any choice must work without users installing anything.

We'll use external hosting for the live service and laptops only for development. Before making a change, we'll compare reliability, audio quality, privacy, upkeep and cost. We'll also test several calls at once, different networks and reconnects. If we add a media server, we'll test what happens when it goes down.

### 5. Later

- Remove old deployment files
- Decide what the desktop app should add over the website

### Future ideas (on hold)

- **Optional desktop app, possibly in Python:** could add push-to-talk while a flight simulator is in focus. It would work alongside the website, not replace it.
- **TeamSpeak 3:** would normally require users to install its app, so it doesn't fit the current plan.

See [CLAUDE.md](CLAUDE.md) for technical details and the full plan.

## Local development

These steps run the web app and Worker on your computer.

You'll need Git, npm and Node.js. CI uses Node 22; check Wrangler's requirements if you use another version.

```bash
git clone https://github.com/wizalskii/fssphonecall.git
cd fssphonecall
npm ci
npm run build:shared
```

1. Create `client/.env`:

   ```dotenv
   VITE_SERVER_URL=http://localhost:8787
   ```

   Wrangler normally uses port 8787. If it shows a different port, use that one. `client/.env.example` still has the old port, 3001.

2. Create `worker/.dev.vars`. Git ignores this file because it contains secrets:

   ```dotenv
   CLIENT_URL=http://localhost:5173
   VATSIM_AUTH_URL=https://auth.vatsim.net
   VATSIM_CLIENT_ID=your-client-id
   VATSIM_CLIENT_SECRET=your-client-secret
   VATSIM_REDIRECT_URI=http://localhost:8787/auth/vatsim/callback
   JWT_SECRET=use-a-long-random-value
   ```

   Use VATSIM credentials that allow this redirect URL, and set `VATSIM_AUTH_URL` to the matching VATSIM environment. You can also add `TURN_KEY_ID` and `TURN_API_TOKEN`. Without them, calls use STUN only and may fail on some networks. **Never commit secrets.**

3. Start the app, then open `http://localhost:5173`:

   ```bash
   npm run dev
   ```

## Testing

From the repo root:

```bash
npm run build:shared
npm run type-check:worker
(cd worker && npm test)
(cd client && npm test)
npm run build:client
```

To test a call, use two separate browser profiles and VATSIM test accounts: one pilot and one controller who meets the rating requirement. Check answering, rejecting, hanging up, reconnecting, muting and audio in both directions. **After every call, check that the browser's mic indicator turns off.** Automated tests don't cover live audio or real network problems.

## Deployment

**Pushing or merging to `main` deploys the Worker to production once CI passes.** That workflow doesn't deploy the web app or homepage.

**For the new phone screens, deploy the Worker before the web app.** Older Workers reject sign-ons without a frequency. The new Worker supports both the old and new web apps. Everyone will need to sign in again once after this update.

A `v*` tag or a manual run starts the desktop workflow, which builds Windows and macOS installers and publishes them. Don't run it without a maintainer's approval.

## Contributing

- [wizalskii](https://github.com/wizalskii): repo owner and maintainer
- [miguellini37](https://github.com/miguellini37) (Mike): co-contributor

Pull the latest changes, create a branch, and open a focused pull request explaining what you changed and tested. Please report security problems privately to a maintainer, not in a public issue.

## License

The package files list the MIT license, but the repo doesn't include a `LICENSE` file yet.

## Credits

Built for VATSIM training and testing by the project contributors and the ZLC ARTCC community.
