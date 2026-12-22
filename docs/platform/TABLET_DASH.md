# Tablet dash

A dashboard and button box on a tablet next to the rig, served by Curb & Apex over the home network. It replaces a
third-party dash app (SimDashboard). Decided with the user on 2026-12-09: no native app (a web page served by
Curb & Apex), PIN pairing (the tablet may be hard-mounted, so no QR code), one Android tablet for now, buttons that control
AC EVO **and** Curb & Apex, and several screens.

Code: `src/dash.js` (server, pairing, actions), `src/keys.js` (key presses), `src/evoinput.js` (AC EVO's keyboard
bindings), `public/dash/` (the tablet page), `public/tabletdash.js` (the Curb & Apex page, `#/tabletdash`),
`android/` (the Android app, since 2026-12-15).
Tests: `test/tabletdash.test.js`.

## Phases

| Phase | What | State |
|---|---|---|
| D0 | Check that AC EVO accepts SendInput key presses; this threat model | Tool built (Tablet dash → More → Check key presses); **in-game check by the user pending** |
| D1 | LAN server (off by default), PIN pairing, device list, live stream, screen size, built-in 3-screen dash | Built |
| D2 | Buttons: AC EVO actions (bound automatically), Curb & Apex switches, hold/tap, screen switching (swipe, tabs, wheel button) | Built |
| D3 | WYSIWYG editor per screen at the tablet's resolution, own images and fonts | Next |
| D4 | Formulas, custom JS widgets in a sandbox, Gemini builds and edits dashboards | Later |
| D5 | Android app (discovery, keep-awake, full screen, pairing handed over from the browser) | **App built 2026-12-15**; on a real tablet: pending |
| D5b | Zip export/import; opt-in HTTPS | Later |

## How it works

- **Two servers.** Curb & Apex's own server stays on `127.0.0.1:8080`. The tablet dash is a second `http.Server` on
  `0.0.0.0:<port>` (8090 by default), started only when switched on in Curb & Apex. It serves `public/dash/*`, the Barlow
  fonts and six routes (`/api/pair`, `/api/me`, `/api/screen`, `/api/action`, `/api/live`, `/api/tests`; since 2026-12-14 the Tests screen reads the checks waiting for the driver and answers them through `/api/action` `{paddock: 'test'}`: Works / Doesn't work / Skip on a known test id only). Nothing else of Curb & Apex
  is reachable through it: no laps, settings, setups or files from `data\`.
- **Live data.** Server-sent events (`/api/live`): `f` frames at 30 Hz from the HUD snapshot and the latest telemetry
  frame, `sw` (Live switches changed), `cfg` (buttons changed), `screen` (a wheel button flips the screen). A tablet whose
  connection lags skips frames (`writableLength` check); frames never pile up. SSE rather than WebSocket: Node has no
  WebSocket server built in, and button presses go as small POSTs over the same keep-alive connection.
- **Kill switch.** While the PL9 kill switch is on, frames carry no delta, reference or predicted time. What the car's
  own dash shows (speed, gear, revs, fuel, tyres) stays.
- **No live data.** The Drive screen says why, from Curb & Apex's telemetry state: *In the menus*, *Paused*, *Replay*,
  *AC EVO is not running*, *Waiting for AC EVO*, *Telemetry stopped*.
- **Button colours** (2026-12-14), by what a button does (`toneOf` in `src/dash.js`): pit limiter yellow with hazard
  stripes, ignition red, starter green, TC amber, ABS orange, brake bias cyan, maps (engine, ERS, diff, dampers)
  purple, lights and wipers white, cameras and game UI steel, keys of your choice graphite. On the Curb & Apex screen,
  switches are dark keys with a status light, one-shot actions have a lime strip.

## Pairing

1. In Curb & Apex, *Pair a device* shows a 6-digit PIN (`crypto.randomInt`), valid 2 minutes, 5 wrong tries, then closed.
2. The tablet opens `http://<pc>:8090`, enters the PIN on a number pad and names the device.
3. Curb & Apex answers with a random 32-byte device key in a cookie: `HttpOnly; SameSite=Strict; Max-Age=10 years`.
   Curb & Apex keeps only its SHA-256 in `data\dash.json` (compared with `timingSafeEqual`).
4. Curb & Apex lists devices (name, screen size, connected / last seen) with Rename and Remove. Remove closes the device's
   stream and releases its held keys at once. At most 8 devices.

`data\dash.json` is not in backups (`src/backup.js` copies named files only), so a restore never brings back a device
key; a tablet just pairs again.

## Android app (2026-12-15)

Decided with the user: a **wrapper**, not a native rebuild (the dash page stays the one place the dash is made);
pairing **handed over** from the paired browser (no second PIN); **built on this PC**; the download is offered **only
right after the first pairing** in a browser on Android (not on a permanent menu, not in Curb & Apex's page).

- **What it is.** `android/`: one activity with a WebView on `http://<pc>:<port>/`, no AndroidX, no Gradle, about
  25 KB. It adds what a browser cannot: immersive full screen, `FLAG_KEEP_SCREEN_ON`, finding the PC, reconnecting.
  The WebView's user agent ends in `PaddockDash/<version>`: the page then hides its own full-screen button and the
  stay-awake tip, and never offers the app. Back on the dash shows the connection panel (found PCs, an address field,
  *Back to the dash*); back there twice closes the app.
- **Finding the PC.** The app broadcasts `PADDOCK_DASH_DISCOVER 1` over UDP to port 8090 (and the last PC's port) on
  255.255.255.255 and each network's broadcast address; Curb & Apex answers `{"paddock":"dash","port":…,"name":<PC name>}`
  from a UDP socket on the dash's port number, open only while the dash is on. One PC answering: the app goes there
  (first start, or the PC got a new address); several: the driver picks. While the dash is up, the app checks
  `/manifest.json` every 5 s; 3 misses in a row and it shows the panel and looks again.
- **Getting it.** After the first PIN pairing in a browser on Android, the page sets `paddockDash.appOffer` and shows a
  card: *Download the app* (`/paddock-dash.apk`, served without a device key: it holds nothing secret; in a release build,
  which leaves the APK out of the zip, the `Paddock-dash.apk` asset of that version's GitHub release), install
  steps, **Open in app**, *Continue in browser*. The card stays across reloads (the driver leaves to install) until
  *Open in app* or *Continue in browser*.
- **Handing the pairing over.** *Open in app* asks `POST /api/handover` (paired devices only) for a one-time code and
  opens `intent://pair?host=<pc:port>&code=<code>#Intent;scheme=paddockdash;package=io.github.mkulacki.paddockdash;
  S.browser_fallback_url=<dash>/#noapp;end`. No app: Chrome goes to `#noapp` and the card says to install it first.
  The app loads `http://<pc:port>/#handover=<code>`; the page removes the code from the address and, unless it is
  paired already, swaps it at `POST /api/claim` for a device key of its own (same cookie as PIN pairing). The app is a
  device of its own (`app: true`, shown as *· app* in Curb & Apex), named after the browser's device + " app".
- **Feedback** (2026-12-19). A pressed button turns solid white (light caps: lime) while the finger is on it and for
  350 ms after it acted, so a quick tap is seen. The page no longer vibrates (the user did not want it); the app 1.0.1
  still offers `window.PaddockApp.buzz(kind)`, which nothing calls now.
- **Swiping** (2026-12-15). The dash sets `touch-action: pan-y` (tiles `none`), so a sideways move is the page's swipe and
  not the browser's (before, Chrome claimed it and cancelled the pointer). A swipe can start anywhere, tab bar and tiles
  included, except a hold button; it changes screen past 15 % of the width (at most 100 px) or on a quick flick. Tap
  buttons act on release when the finger did not swipe or leave the button; the click that ends a swipe is swallowed.
- **Building it.** `npm run android` (`android/build.mjs`): aapt2 → javac (Java 8 level, `core-lambda-stubs.jar`) → d8 →
  zipalign → apksigner, into `public/dash/paddock-dash.apk` + `paddock-dash.json` (version, size, SHA-256), both
  committed, so every Curb & Apex build knows the app without the Android SDK. The release zip leaves the APK out (overtake.gg
  gets no APK); it is uploaded to the GitHub release as `Paddock-dash.apk` instead (CLAUDE.md release checklist). Needs the JDK 17 and Android SDK in
  `E:\android-sdk` (`jdk-17`, `cmdline-tools\latest`, `platforms;android-34`, `build-tools;34.0.0`) or
  `ANDROID_HOME` / `JAVA_HOME`. Bump `android/version.json` (`versionCode` +1) for every changed APK.
- **Signing key.** Made on the first build, outside the repo: `%USERPROFILE%\.android\paddock-dash.jks` and its random
  password in `paddock-dash.jks.pass` (`PADDOCK_DASH_KEYSTORE` to move them). **Back both up**: Android installs an
  update only over an app signed with the same key; with a new key the driver must uninstall the old app first (and
  pair again).

## Threat model

Assets: the driver's laps and settings (not reachable through the dash server at all), the ability to press keys on
the PC, and the Live switches.

| Threat | Mitigation |
|---|---|
| Someone else on the Wi-Fi opens the dash | Nothing but the page and the pairing route answers without a device key. Pairing needs the PIN, which is only on the PC's screen, only after a click, for 2 minutes, 5 tries (1 in 200,000 per pairing window). |
| Brute-forcing a device key | 256 random bits. |
| A web page in some browser makes the tablet (or PC) send requests | POSTs need the `X-Paddock-Dash` header (cross-site requests with it need a CORS preflight, which is never answered) and a matching `Origin`; the cookie is `SameSite=Strict`. |
| Sniffing on the home Wi-Fi (plain HTTP) | Accepted for D1/D2 and stated here: a sniffer could copy the device key. Its reach is limited to what a tablet can do (below). Opt-in HTTPS is planned for D5b. |
| A paired device (or a stolen key) misuses key presses | Only keys configured on the buttons, or the AC EVO key of an action on a button. Keys go only to AC EVO when it is the window in front (on by default, `onlyGame`). Held keys are released when the device's stream closes, on Remove, on quit, and after 20 s. |
| A paired device flips settings that send data away | The tablet can change only `hud, overlay, spotter, spotterPoints, mark, paused, target, layout`. Not `share` (sending laps to the leaderboard). |
| Script injection into the dash page | CSP `default-src 'self'` (no inline script), `frame-ancestors 'none'`; device names and labels are stripped of `<>` and control characters and escaped when drawn; the device key is HttpOnly, so the page's own scripts (later: custom widgets) can never read it. |
| A page asks for the app hand-over | `/api/handover` needs a device key and the dash's header; the code is 144 random bits, used once, 2 minutes, and dies with the device that made it. `/api/claim` needs the header too. The intent names the app's package, so no other app gets the code. |
| Discovery used against others | UDP answers only private-network senders (10/8, 172.16/12, 192.168/16, 127/8, 169.254/16), at most 20 a second, with ~60 bytes (the dash's port and the PC's name): no reflector towards the internet. Open only while the dash is on. |
| The app goes elsewhere | It loads nothing but `http://<the PC>/`: links to anywhere else are refused; no JavaScript bridge into the app; no file access; `allowBackup="false"`, so the device key never leaves the tablet in a backup. |
| The listener left open by mistake | Off by default; the Curb & Apex page says when it is on and which addresses it listens on; it stops when Curb & Apex quits. |

## AC EVO's keyboard bindings (worked out 2026-12-09)

`Saved Games\ACE\input_keyboard.keyboardinputconfiguration` is protobuf:

```
1: packed varints            modifier keys (16 Shift, 17 Ctrl, 18 Alt)
2: repeated binding
   1: action key             1: action id, 2: 1 (on bindings made in the Controls screen and many defaults),
                             3: slot (1 / 2 for the two directions of an _X_2 action), 4: context (-1 everywhere,
                             200 menus, absent on camera moves), 5: action id again
   2: Windows VK code        e.g. 33 PgUp, 112 F1, 124 F13
   3: packed varints         modifier VKs held with it (17 = Ctrl; 16, 17 = Shift+Ctrl)
3: (empty)
```

- Action names: `content.kspkg` → `system\input_action_sorting.table` (field 26 = `{1: id, 2: "InputAction_…"}`).
  252 actions on the game version checked.
- Labels: `uiresources\localization\en.loc` lines `binding-<kebab-name>[slot]=Label`, e.g. `binding-pit-limiter-toggle`,
  `binding-traction-control-cycle1=Traction Control Setting Decrease`, `…cycle2=…Increase`,
  `binding-brake-bias-cycle1=Brake Bias Rear`. Slot 1 decreases, slot 2 increases.
- The game's defaults: `system\input\keyboard_default.settingspreset`. Device (wheel) bindings:
  `input_devices.inputdeviceconfiguration`, same binding message with a button number in field 2.

Every AC EVO action on a tablet button gets a key of its own, automatically (2026-12-19, the user's choice): every 15 s,
while the dash is on and AC EVO is closed, Curb & Apex adds a binding for an action (and slot) that has **no** keyboard key,
copying what the game writes for a binding made in its Controls screen (field 2 = 1, context -1), and **moves** an
action whose key also does another action (same VK and modifiers, neither in the menus-only context 200) to a free
key: its action key bytes stay, the VK changes, modifiers go. The other action keeps the old key, so the driver's
keyboard loses nothing. Free keys: F13–F24 first (no physical key, nothing else
uses them), then unused F1–F12 (never F8, the HUD's), then unused letters; never the numpad (with Num Lock off its keys
become Home, End, PgUp…), Esc, Enter, Space, Tab or arrows. The file is written only while AC EVO is closed (it writes
its controls back on exit), after a copy into `data\evo-input-backups` (last 10 kept), and it is read back first to
check every other binding is unchanged. No binding is ever removed.

Open questions for D0 (in game):
- Does AC EVO act on SendInput scan codes? (Tablet dash → More → Check key presses.)
- Does it act on F13–F24 bound this way? (Set up in AC EVO, then press a button bound to F13.)
- The user's own file has the same key on two actions (Insert: ABS + and Brake Bias Rear; Home: Ignition and Brake
  Bias Front; PgUp: Pit Limiter and Engine Map −), probably numpad bindings made with Num Lock off. The page lists such
  conflicts; whether one press really does both in game is to be checked.
