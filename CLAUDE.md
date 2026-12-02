# CLAUDE.md

Guidance for Claude Code and contributors. Where this file and the code disagree, trust the code and fix this file.

## Project

**vFSS Phone** (repo: `wizalskii/fssphonecall`) is a **web-based phone** for VATSIM, built for the Salt Lake City ARTCC (ZLC). Pilots call Flight Service controllers, mainly for IFR clearances. It is a **beta for testing only**, not for live VATSIM operations.

- Web app: `https://client.virtualfssphone.cc`
- Maintainers: `wizalskii` (repo owner) and `miguellini37` (Mike, co-contributor). Both actively work on this repo, so pull before starting, use a branch and PR for each change, and don't rewrite shared history.

**Status labels:** "Current" sections describe code that exists. Everything under "Roadmap" is **planned, not built**. Don't describe planned work as finished.

## Direction: web first

**The website is the main product.** Users should be able to open a link, sign in with VATSIM and make calls without installing anything. Some users aren't comfortable downloading extra software.

- Build on the existing React app and Cloudflare Worker. Don't rewrite them in Python unless the maintainers decide to.
- Choose voice options that work in the browser. Calls must not require a separate app.
- Keep secrets on the server. Everything in the client build is public, including all `VITE_*` values.
- A desktop app, possibly in Python, is only a **future idea**. Don't start one, or add Electron features, unless the maintainers ask. Keep the existing Electron code until both maintainers agree to remove it.

## Current status (2026-12-01)

Update or remove this section as things change. Check `git status` and `git log` before relying on it.

**On local branch `feat/phone-ui`, based on `16bd628`. Not committed, pushed or deployed:**
- Pilot cell phone, controller desk phone, CID-only caller ID, and open mic with Mute
- WebSocket reliability fixes
- Stricter login checks and the S1-or-higher rule, enforced by the server

These changes are mixed together in the working tree, and some files contain more than one of them. Separate them carefully if they go into different PRs.

**Local results:**
- The shared build, Worker type-check and client build pass, along with 140 Worker tests and 46 client tests.
- All 85 browser checks pass. Separate tests for two-way Firefox audio with fake mics, login with a fake VATSIM server, replaced connections, stale connections and a server restart during a call also pass. These scripts aren't in the repo.
- The current web app can sign on, call and hang up with the new Worker.
- `wizalskii` liked the phone screens and made a call between them on one laptop. Speaker feedback confirmed that real mic audio reached the speakers. Use headphones when testing on one computer.

**Not tested:** real VATSIM login, calls between two networks, TURN, Safari on iPhone, choosing specific audio devices, Cloudflare's live network, Wi-Fi changes, laptop sleep, hours in a background tab, and closing connections that no longer meet the rules after a real Worker update.

**Before release:**
1. Keep the backend on Cloudflare; don't move it to Railway. `wizalskii` confirmed in the dashboard (2026-12-01) that the `fssphone-server` Worker has `fsp.virtualfssphone.cc` as a custom domain or route. That is the same Worker name as in `worker/wrangler.toml`. Still to check, with Mike's help if needed: that the dashboard account matches `account_id` in that file, that recent deployments came from CI, how the client and homepage are deployed, and whether `TURN_KEY_ID` and `TURN_API_TOKEN` exist. The domain isn't set in `wrangler.toml`, so it's managed outside the repo. Never share secret values.
2. Find out whether the client deploys automatically from GitHub. If it does, hold back the client changes until the new Worker is live.
3. Agree on the release plan privately with Mike before pushing anything. A separate backend PR first is recommended, but not decided.
4. Deploy the Worker, then the client. Everyone will need to sign in again once.
5. Update the storage and STUN server sections of `PrivacyPolicy.tsx`, which are out of date, before releasing the new client.
6. `npm ci` reported 52 package security warnings (2 low, 13 moderate, 34 high, 3 critical). They haven't been reviewed. Don't run `npm audit fix` without checking what it changes.

**Waiting on the maintainers:**
- Cloudflare findings and approval to commit, push, open PRs or deploy
- The name and email for `wizalskii`'s commits. GitHub's private no-reply email is recommended.
- Whether to sign controllers off when their 8-hour login expires. Recommended: yes, after any current call ends.

## Current architecture

npm workspaces: `client`, `worker`, `shared`, `electron`. `homepage/` is a separate static site.

| Path | Purpose |
|---|---|
| `client/` | React 18, TypeScript, Vite, Tailwind |
| `worker/` | Cloudflare Worker and the `LobbyDO` Durable Object |
| `shared/types/` | Shared types and WebSocket messages |
| `electron/` | Unfinished desktop app; on hold |
| `homepage/` | Static landing page |

There is no `server/` directory. Express, Socket.IO and Railway were replaced by Cloudflare. `Dockerfile`, `railway.json`, `nixpacks.toml`, `RAILWAY_DEPLOYMENT.md` and possibly `GITHUB_SETUP.md` are left over from the old setup. Don't use them as a reference, and ask before deleting them.

### Key files

- `worker/src/index.ts`: HTTP routes and WebSocket upgrade
- `worker/src/lobby.ts`: connections, controllers, calls, WebRTC message relay
- `worker/src/auth.ts`, `worker/src/utils/jwt.ts`: VATSIM login, session tokens, WebSocket tickets
- `worker/src/services/`: `CallManager` and `ControllerRegistry`
- `shared/types/protocol.ts`: all WebSocket message types
- `client/src/services/socketService.ts`: WebSocket client and reconnects
- `client/src/services/voiceSession.ts`: mic and peer connection for **one** call
- `client/src/hooks/useWebRTC.ts`: call audio for the phones (mic, mute, speaker, volume); wraps `VoiceSession`
- `client/src/hooks/usePilotCall.ts`, `useControllerPhone.ts`: call messages, sounds and cleanup for each phone
- `client/src/utils/callState.ts`: pure call-state reducers
- `client/src/services/controllerDirectory.ts`: controller list that stays available between pages
- `client/src/utils/phoneSounds.ts`: generated ring, ringback, busy and keypad tones
- `client/src/components/cellphone/`, `deskphone/`: phone screens
- `worker/src/utils/requests.ts`: sign-on and call checks
- `client/src/hooks/useVatsimStatus.ts`: VATSIM status, polled every 30 seconds
- `client/src/pages/PilotView.tsx`, `ControllerView.tsx`: connect the call hooks to the phone screens
- `shared/types/rating.ts`: `canControl()`, the S1-or-higher rule used by the app and server
- `worker/src/utils/user.ts`: checks user details from VATSIM and tokens
- `client/src/components/common/RatingGate.tsx`: hides the controller page; the real check is on the server

### Worker routes

| Route | Purpose |
|---|---|
| `/auth/vatsim`, `/auth/vatsim/callback` | VATSIM login |
| `/auth/me` | Current user |
| `/ws-ticket` | Exchanges a session token for a WebSocket ticket |
| `/ws` | WebSocket connection to `LobbyDO` |
| `/turn-credentials` | Short-lived Cloudflare TURN credentials |
| `/vatsim-status?cid=` | VATSIM data feed lookup, cached for 15 seconds |
| `/health` | Health check |

### Login and connection

1. VATSIM login returns the user's CID, name and rating.
2. The Worker issues an 8-hour session token, which the client keeps in `localStorage` as `fssphone_token`.
3. The client exchanges it for a 60-second, single-use WebSocket ticket.
4. The Worker verifies the ticket and passes the user's CID and rating to the single `LobbyDO` instance in `X-User-*` headers. **It never passes the name.**
5. `LobbyDO` gives each WebSocket a new `connectionId`. A reconnect always gets a new ID.

The rating in the session token is the one from login. A rating change doesn't take effect until the user signs in again.

**Login rules**
- Every token has a `purpose`: `session`, `ws-ticket` or `oauth-state`. Only sign and check tokens with the functions in `jwt.ts`, which require HS256, an expiry, a token ID and the right purpose. Never accept a token based only on its signature.
- `parseUser()` requires a valid CID, a whole-number rating and all other user details. Invalid details are refused, with no default values.
- Only a 401 signs the user out. `AuthContext` keeps the login and retries after network or server errors.

### Controller ratings

**Only S1 and above can be controllers.** `canControl()` allows whole numbers from 2 (S1) to 12 (ADM), including SUP. Inactive (-1), suspended (0), OBS (1), missing and unknown ratings are refused. VATSIM's [developer docs](https://vatsim.dev/resources/ratings) and live data feed both list these IDs (checked 2026-12-01).

- `checkRegistration()` uses the rating from the verified ticket before changing any state. It ignores any rating in the message.
- After a restart, `restoreState()` checks existing connections again and closes any that no longer follow the rules.
- The app uses the same rule for the Controller button and `RatingGate`, but **only the server's check is security**. Any VATSIM user who can sign in can use the pilot phone.
- `client/vite.config.ts` and `client/vitest.config.ts` load `@fssphone/shared` from its source, because Vite's dev server can't load the compiled CommonJS version.

### Call flow

1. The controller sends `controller:register` with a position (`callsign`). Their phone shows it's online only after the server replies with `controller:updated`, and everyone gets the updated list.
2. The pilot's browser opens the mic with its track disabled, then sends `call:initiate`. The controller is marked `busy`; the pilot gets `call:ringing` and the controller gets `call:incoming`.
3. The controller's browser opens the mic with its track disabled, then sends `call:answer`, and both sides get `call:established`.
4. The pilot's client creates the WebRTC offer. `LobbyDO` relays the offer, answer and ICE candidates, but only between the two people in the call.
5. **Audio doesn't go through the Worker.** It travels directly between browsers, or through Cloudflare TURN when needed.
6. Either side can send `call:hangup`.

If the controller signs off, their call ends too.

`error` messages may include a `code`: `busy`, `unavailable`, `call_failed` or `registration_failed`. Use the code instead of matching the message text.

### Microphone safety

Calls use an **open mic with Mute**, not push-to-talk. A mic left on after a call is a serious privacy bug, so keep these rules:

- Create a new `VoiceSession` for every call attempt. After `close()`, it must never turn the mic on or reconnect. Check `closed` after every `await`.
- Keep the mic track disabled until `call:established`.
- Every way a call can end must run the same cleanup, including leaving the page, losing the WebSocket and WebRTC failure. Cleanup must check the latest state (`ref.current`), not the last rendered state, so it can't close a newer call.
- If the pilot cancels before `call:ringing` arrives, hang up that call when it does.
- `VoiceSession` queues messages that arrive before the peer connection is ready; keep that behavior.

### Connection reliability

**Client (`socketService.ts`)**
- `isConnected` becomes true after the server's `welcome`, not when the socket opens.
- The client pings on connect and then every 25 seconds. If nothing arrives within 10 seconds of a ping, it treats the connection as dead and reconnects. It also pings when the network or tab comes back, and after sending a message on a quiet connection.
- Retries slow down to a maximum of 30 seconds, with some randomness. They go back to being fast only after a connection lasts 10 seconds. A 401 stops retries and asks the user to sign in.
- Each connection attempt has a number. Check it after every `await` and in every socket handler, so an older attempt can't reconnect after sign-out.
- `send()` returns `false` if a message couldn't be sent. `true` doesn't guarantee delivery.
- Signing out closes the connection from any page (`AuthContext`).

**Server (`lobby.ts`, `utils/connections.ts`)**
- Each page sends a random `client` ID when it connects. A new connection immediately replaces an older one with the same ID **and the same CID**, so no ghost controller is left behind. The ID isn't a secret; never use it on its own to identify a user.
- A cleanup alarm runs about every 2 minutes when needed. It removes connections that haven't pinged for 150 seconds, so a dead one may take up to about 4.5 minutes to disappear. **Keep the 150-second limit:** browsers can slow background tabs to about one ping a minute. Connections that have never pinged are kept because older clients don't ping.
- The Durable Object has only one alarm. Use `scheduleCleanup()` instead of calling `setAlarm()` elsewhere. It replaces alarms that are over a minute late; without that, one missed alarm stopped cleanup permanently in local testing.
- Send with `trySend()`. `ws.send()` throws on a closing socket, which must not stop other users' updates or cleanup. Close with `dropConnection()`, which doesn't send reserved close codes.
- `parseClientMessage()` ignores incomplete messages. `reconcile()` checks saved state against live connections after a restart.

### Privacy and realism

- **Never send, show or store users' real names in `LobbyDO`, call data or controller data.** Users can see their own name from `/auth/me`. `restore()` removes names from older saved controllers.
- **Caller ID is `Call.pilotCid` only.** The server sets it from the login. Never use client data for caller ID.
- On the pilot's phone, show only what a real phone would. Don't add callsign fields, frequencies, online or busy labels, or controllers' CIDs. `toContacts()` removes everything except the ID and position name.
- The phones can use familiar styles, but not Apple or Cisco logos, names, icons or ringtones.

### Support for older clients

The Worker ignores `frequency` and `pilotCallsign` from older clients. It sets `Call.pilotCallsign` to `CID <cid>` for older controller screens. Remove these fields once the old client is no longer in use.

### Stored state

Durable Object storage uses these key prefixes: `ctrl:` (controllers), `call:` (calls) and `ticket:` (used tickets). User details and `connectionId` are stored as a WebSocket attachment. The Durable Object can hibernate at any time, so anything that must survive has to be in storage or an attachment, not just in memory. Save every change to a call or controller.

## Commands

CI uses Node 20. Check the installed Wrangler version's Node requirement if you use another version.

```bash
npm ci                      # install locked dependencies, from the repo root
npm run build:shared        # required before running Worker tests
npm run dev                 # Worker and client
npm run dev:electron        # client and Electron; doesn't start the Worker
npm run build               # shared and client
npm run type-check:worker
(cd worker && npm test)     # Vitest
(cd client && npm test)     # Vitest
```

Worker tests import from `shared/dist`, so rebuild `shared` after changing it. Before opening a PR, run the same checks as CI: build `shared`, type-check the Worker, run the Worker and client tests, then build the client. Tests cover call tracking, the controller registry, request, rating and connection checks, VATSIM user details, token purposes, contacts, call states, `socketService` with fake sockets, and `VoiceSession` with fake browser audio. They don't cover `LobbyDO`, the React hooks, real networks or live audio. `client/vitest.config.ts` is separate because the app and Vitest use different Vite versions.

### Local setup

- The client runs on port 5173 and defaults to a Worker on **3001**, but `wrangler dev` normally uses **8787**. Set `VITE_SERVER_URL=http://localhost:8787` in `client/.env`, or whichever port Wrangler prints. `client/.env.example` still says 3001.
- Put local Worker settings in `worker/.dev.vars`, which Git ignores.
- Set `CLIENT_URL=http://localhost:5173` there. Otherwise CORS and the login redirect use the production site.
- Full local login needs VATSIM credentials with a matching redirect URL.

| Setting | Location |
|---|---|
| `VITE_SERVER_URL` | Client build |
| `CLIENT_URL`, `VATSIM_AUTH_URL`, `REQUIRE_VATSIM_CONNECTION` | `worker/wrangler.toml`; override locally in `.dev.vars` |
| `VATSIM_CLIENT_ID`, `VATSIM_CLIENT_SECRET`, `VATSIM_REDIRECT_URI`, `JWT_SECRET` | Worker secrets |
| `TURN_KEY_ID`, `TURN_API_TOKEN` | Worker secrets; without them calls use STUN only and may fail on some networks |

Never commit secrets or user tokens, and don't log them. This repo is public.

### Deployment

**Pushing or merging to `main` deploys the Worker to production once CI passes.** The workflow doesn't deploy the client or homepage. Their Cloudflare hosting is configured outside this repo, so confirm how it works before changing it. A `v*` tag, or a manual run, starts the Electron workflow, which also publishes to R2. Get a maintainer's approval before merging, tagging, deploying or running that workflow.

**For the new phone screens, deploy the Worker before the client.** Older Workers reject sign-ons without a frequency.

## Known issues

Unless noted, these were found by reading the code and haven't been reproduced.

**Access**
- Ratings are checked at sign-on and after a restart. A controller who stays connected isn't checked against VATSIM again, and their connection can outlast their 8-hour login. They must sign in again if it drops.
- `REQUIRE_VATSIM_CONNECTION` only shows a warning; it doesn't block anyone.

**WebSocket and calls**
- A dropped WebSocket ends the call on the server, even if the audio is still connected. Reconnecting gets a new `connectionId`, and calls can't be resumed.
- A sent message can still be lost if the connection dies. The client notices within about 10 seconds and ends the call, but doesn't resend the message.
- Ringing calls have no server timeout, so a controller can stay `busy`.
- The home page doesn't show a message when sign-in fails (`/?error=...`).

**Audio and settings**
- There is no WebRTC recovery (ICE restart) or quality monitoring.
- Mute works only on the page. Users must mute before transmitting in a simulator, or the other person will hear them.

**Electron (on hold)**
- Global push-to-talk is a stub, and the configured icon files are missing.
- Asset paths, `BrowserRouter` and the login redirect are set up for the web, not for a packaged app loaded from `file://`.
- Installer names don't appear to match the upload step, there is no Linux build, and the homepage download buttons go to `#`.

## Roadmap (planned, not built)

Suggested order:

### 1. Enforce controller ratings on the server

**Built:** S1 and above, enforced by the server. See "Controller ratings" above. Positions, rosters and VATSIM connections aren't checked.

**Maintainers to decide:**
- Whether some positions need higher ratings
- Whether to require ZLC roster membership or facility approval; a rating alone doesn't prove either
- Whether controllers must be connected to VATSIM in a matching position
- How soon rating changes should take effect, and whether to disconnect controllers when their 8-hour login expires (ideally not during a call)

Requiring a VATSIM connection is a separate rule from the rating check. If added, enforce it on the server and decide what happens when the VATSIM feed is down or out of date.

### 2. Make WebSocket connections reliable

Do this before adding a VoIP server. **Any voice option will still need reliable call setup.** Fix the Worker and React client together, and test them together.

**Built:** client heartbeat, slower retries, sign-in prompt for expired logins, message validation, dead-connection cleanup, and checks on restored calls. See "Connection reliability" above.

**Still planned:**
1. After release, check close codes in the Worker logs to find out why connections drop. Don't log tokens or call setup data.
2. Keep call participants separate from `connectionId`, and add a short grace period so a dropped connection doesn't end the call. Only the same signed-in user may resume, and old or duplicate connections must not end the call. Follow the microphone safety rules above.
3. Add server timeouts for ringing and reconnecting. Save the deadlines so they survive hibernation, and use the existing alarm for them.
4. Test on real networks: Wi-Fi changes, laptop sleep, and controllers left in a background tab for hours.

### 3. Improve the web app

- Make it easier to mute while a flight simulator is in focus. A normal web page can't provide a reliable system-wide key. Test taking calls on a phone or tablet beside the simulator.
- Warn users in the app that the mic stays on while they use another window, and recommend a headset. Let them test their audio before a call.
- Test current Chrome, Edge, Firefox and Safari, including phones and tablets. Microphone access requires HTTPS, except on localhost. Mobile browsers may pause pages in the background.
- Make the main controls usable with a keyboard, touchscreen and screen reader.
- Replace the login token in the callback URL with a short-lived, single-use code tied to the browser that started the login. Also review how session tokens are stored.
- Hide or clearly label the homepage's desktop downloads, since they aren't available.
- Document who manages the client, homepage and domain, and how to deploy and roll back each one.
- Check Cloudflare usage. Reduce VATSIM status checks where possible, and watch for CPU limit errors from processing the full data feed.

### 4. Choose and add a VoIP system

**Goal:** give each pilot and controller reliable, private audio **in the browser, with nothing to install**. No new system has been chosen.

The existing WebRTC audio is already a form of VoIP. **Recommended:** improve and measure it first, including its TURN fallback. If it isn't reliable enough, test LiveKit next. Don't add a media server without evidence that it's needed. Keep the current audio working until any replacement has been tested.

Keep VATSIM login, controller availability and call control in vFSS. The voice system should only handle audio, behind a small server-side interface such as `createSession`, `authorizeParticipant`, `endSession` and `health`. The server must decide who can join each call.

| Option | Advantages | Drawbacks |
|---|---|---|
| Current WebRTC + TURN (**improve first**) | Already built, nothing to install, no media server to run | Needs recovery and monitoring; some networks need TURN |
| LiveKit (**test next if needed**) | Open source, made for WebRTC, has a browser SDK, self-hosted or cloud | Adds a media server or paid service, plus access tokens |
| Asterisk or FreeSWITCH | Open-source phone systems that support WebRTC | More complex; most useful if we need real phone features |
| Mumble | Open source, made for low-latency voice | Browser use needs an extra web client and gateway |
| TeamSpeak 3 (**on hold**) | Its desktop app handles audio devices and push-to-talk | Proprietary; standard use needs a separate app, which conflicts with our no-install goal |

Check current licenses and features before choosing.

#### Hosting

- **Use external hosting for the live service.** Use a laptop only for development and small tests.
- Keep the website static, and keep the API on Cloudflare. **Improving the current WebRTC audio doesn't require a VPS.**
- LiveKit needs LiveKit Cloud or a suitable server with a domain, TLS and open network ports. A standard public web tunnel won't carry its UDP audio. Only the backend should create its short-lived, per-call access tokens; never put its API secret in the client.
- Check current prices and plan limits before choosing. Set billing alerts, but don't assume they limit spending.
- Update the privacy policy before sending audio through a media server. Don't record calls.

#### Testing before choosing

Measure the current WebRTC audio first. If it doesn't meet the goals, build a small browser prototype with LiveKit. Compare setup steps, connection success, delay, audio quality, reconnects, privacy, maintenance and cost. Before release, these tests must pass, where they apply:

- Two-way audio and talk controls work in each supported browser, on different networks, including restrictive ones. Test TURN on its own too.
- Talk controls work safely while the simulator is in focus, and the mic never stays on by accident.
- Several calls at once stay separate, and nobody else can join or listen.
- Network drops, voice server restarts and API outages are handled clearly, with no stuck calls or busy controllers.
- Hangups and timeouts remove access and clean up the call.
- Health checks, alerts, backups, updates and a way to switch back are in place.

### 5. Later

- Remove the old Railway files after both maintainers agree.
- Decide whether to keep or remove the Electron code and its publishing workflow.

## Future ideas (on hold)

These aren't part of the current roadmap. Don't work on them unless the maintainers ask.

**Optional desktop app (possibly Python):** its main benefit would be push-to-talk while a flight simulator is in focus. It would work alongside the website, not replace it, and use the same backend. Server secrets must never be included in the app. Login should open the user's normal browser and return to a temporary `127.0.0.1` listener with a short-lived, single-use code. Protect it with `state` and PKCE between the app and our backend, and never put session tokens in URLs. Possible tools include PySide6, `keyring`, `pynput` and PyInstaller, with `aiortc` or LiveKit for audio. Testing must cover echo cancellation, supported systems, updates and code signing.

**TeamSpeak 3:** only reconsider this if users are willing to install its app. It would need a separate server, secure links between VATSIM and TeamSpeak accounts (never matched by nickname), private channels, reliable cleanup, protected admin access, and a license and privacy review. Keep WebQuery and ServerQuery off the public internet.

## Working rules

- Keep changes focused, and don't mix roadmap items in one PR.
- Enforce access rules in the Worker or `LobbyDO`; interface checks aren't security.
- For new or changed messages, update `shared/types/protocol.ts`, the Worker and the client together. TypeScript types don't check incoming data, so validate messages in the Worker too.
- Add tests for access, call state and reconnect changes.
- For call changes, also test with two separate browser profiles and VATSIM test accounts. Check answer, reject, hangup, busy, mute, reconnect and two-way audio. **Check that the mic turns off after every call.** Say what you did and didn't test.
- Never put server secrets in the client, its `VITE_*` values or its build files.
- Don't add features to the main call flow that require users to install something.
- Pilots use a modern cell phone, and controllers use an office desk phone. Home, Settings and Privacy still have the aviation hardware look. Check light and dark themes, phone screens, keyboard use and reduced motion.
- Update this file and `README.md` when behavior, setup or roadmap status changes.
- Don't put undisclosed security details in public issues or docs. Share them privately with the maintainers.
