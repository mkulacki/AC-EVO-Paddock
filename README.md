# Curb & Apex

[![Support Curb & Apex on Ko-fi](https://img.shields.io/badge/Ko--fi-Buy%20me%20a%20coffee-FF5E5B?style=for-the-badge&logo=ko-fi&logoColor=white)](https://ko-fi.com/kulyk)

Local telemetry recorder, lap analysis, AI driving coach and setup engineer, setup editor, session launcher, mod manager and online leaderboards for **Assetto Corsa EVO**.
Everything runs on your PC; only the leaderboards (when you switch sending on) and the AI features go online. The app is served at http://localhost:8080, or runs in its own window as a desktop app.

> **Beta.** This is an early public version. Expect rough edges, and please report bugs in [Issues](../../issues).
> Curb & Apex was called **AC EVO Paddock** until version 0.13.
> It is an unofficial fan project and is not affiliated with or endorsed by Kunos Simulazioni or 505 Games.

![Replay at Spa: your lap against your ideal lap, on the real road with kerbs](leaderboard/site/img/replay.webp)

![Telemetry: a track map coloured by time lost, next to gap, speed and pedals](leaderboard/site/img/telemetry.webp)

## Download (Windows)

1. Download `Curb-and-Apex-<version>-win64.zip` from the [latest release](../../releases).
2. Unzip it anywhere (for example `D:\Curb and Apex`). It's portable: there's no installer and no Node.js needed.
3. Run `Curb and Apex.exe`. The build isn't code-signed yet, so Windows SmartScreen may warn you: click *More info → Run anyway*.
4. Your laps and settings are stored in the `data\` folder next to the `.exe`. To update, quit the app from the tray icon, then replace everything except `data\`.
5. For the in-game HUD, see [In-game HUD](#in-game-hud-paddock-hud) below. Install it from the tray menu.

`Saved Games\ACE` in this README means AC EVO's own user folder. Curb & Apex asks Windows where your Saved Games folder is, so it also works if you moved it or it has another name, for example `I:\Games\Parties enregistrées`. If Curb & Apex still can't find it, enter it under *Settings → Game files folder* and restart Curb & Apex.

## Run from source

**Requirements:** Windows, AC EVO from Steam, Node.js 22.13 or newer (the database uses the built-in `node:sqlite`, which older 22.x releases only offer behind a flag).

- Double-click `start.bat`. It installs the dependencies, and installs them again whenever `package-lock.json` changes, then opens the browser.
- Or run it by hand: `npm install` first, then `npm start`. **Run `npm install` again after every `git pull`**, because new versions can add packages. For example, the bundled fonts (`@fontsource/barlow`, `@fontsource/barlow-condensed`) were added after 0.4.0-beta.1. Without them the page falls back to system fonts.
- The release zip already contains everything, so people using it never run these commands.
- Start AC EVO and drive. Laps are saved automatically when you cross the line.
  Out laps, laps that pass through the pits and incomplete or restarted laps are discarded. Invalid laps are kept and marked.

Try it without the game:
- `npm run seed`: adds 10 demo laps on a fictional "mock ring".
- `npm run mock`: runs the server with a simulated car driving at 4× speed.

## Desktop app

Curb & Apex also runs as a standalone Windows app (Electron) with its own window and a tray icon.
- `npm run dist` builds it and installs or updates `..\Curb and Apex\` (next to the project folder). The first install creates a desktop shortcut.
  The install's `data\` folder (laps, settings, caches, `logs\paddock.log`) is never touched by updates.
  Quit the app from the tray before updating. `npm run deploy -- "D:\Other\Folder"` installs elsewhere.
- Closing the window keeps the app in the tray, so laps are still recorded. Right-click the tray icon to quit.
- The tray menu also toggles the desktop overlay (Ctrl+Shift+H hides it), installs or removes the in-game HUD,
  and opens the data folder or the log.
- `npm run app` runs the app from source, using this project's `data\`. Run `npm install` first, as above.
- The app and `npm start` use the same port (8080), so run only one of them at a time.
- Shortcuts: F5 reload, F11 full screen, Ctrl +/−/0 zoom, F12 developer tools.
- `npm run make-icon` regenerates `desktop/icon.ico` and `icon.png`.

## Finding your way

- **Simple and Full:** Curb & Apex starts in **Simple**: Home, Race, Sessions, Leaderboards, Setups and Settings, a Home with your last session, the one thing to fix and a big Drive button, and complete session pages with the main corner to work on at the top. The **Simple / Full** switch at the top of the sidebar brings back every page; Curb & Apex remembers your choice.
- **Home** (where Curb & Apex opens): what needs attention, your totals, recent sessions, next practice targets, your best lap per day for the cars and tracks you drive most, and your records. Everything on it comes from your own laps.
- **Sidebar:** Home, Race, Sessions, Development, Leaderboards, Tracks, Cars and Setups, then Game, Mods and Settings. The live status (recording, game state) is at the bottom. Collapse it to icons with the arrow at the bottom or **Ctrl+B**; narrow windows get the icons automatically.
- **Search (Ctrl+K):** type to jump to a page, a Settings section, a track and layout, a recent session, a car's setups, or the progress, consistency or best-against-ideal view of a car and track you have driven. Start with a kind to narrow it down, for example `track brands` or `session monza`. It never starts the game.
- **Shortcuts:** press **?** for the list. **Alt+1…9** open the pages shown in the sidebar, in order.
- **Setup guide** (Home before your first lap, Settings or Ctrl+K "setup guide"): find AC EVO, check the connections, choose the optional parts (AI, online leaderboards, game mods) and drive a first session.
- **Try the demo** (Settings): look around without the game, with a mock car and two earlier sessions. The demo keeps its own data in `data\demo`; none of it reaches your laps, backups or the leaderboard.

## Race tab

Set up a session, press Start, and the Curb & Apex HUD sets it up and starts it inside the game, the way Content Manager does for AC1.
This works with the game closed (Curb & Apex starts it through Steam) or running. If a session is already running, Curb & Apex asks first, then the HUD quits that session.
The in-game HUD (see below) must be installed.

- **Solo:** pick a car in the garage (filters, variants, liveries and the game's own spec sheet) and a track and layout. Then choose the session type: *Practice*, *Hotlap*, *Quick race* or *Race weekend*.
  Next set the time of day and how fast it passes, the weather (static or dynamic) and the track grip. The session lengths, race length (laps or time) and your start position are set here too, along with the AI opponents: count, strength, behaviour, and whether the game picks their cars, uses your car or uses cars you choose.
  The values and limits are the game's own. Only layouts the game offers for the chosen session type can be picked.
- **Online:** save servers (address, port, password) and join one, with the car selected in the game or one you choose.
- **Presets:** save a setup and start it again in one click.
- **Quick picks:** your recent car/track combos, started with the conditions on the page.
- **🎲 Random:** any car and track, combos you've driven, or new combos only.
- For the chosen car and track it shows your best lap, ideal lap and lap count, with a link to *Progress*.
- Progress of a start shows at the top of the tab. An order the game has not carried out within 10 minutes expires.
- Cars and tracks are read from the game's files, including mod cars from `.kspkg` packs in `Saved Games\ACE\mods`.
  The game is also asked which layouts each session type offers and which cars the AI can drive. *Update from game* re-reads both, which is only needed after a game update.

## Setups tab

The setups you save in AC EVO's own setup screen are the library. They are files in `Saved Games\ACE\Car Setups\<car>\<track>\*.carsetup`. Setups are loaded and saved in the game; Curb & Apex reads and edits the files.

- **Track first:** choose a track and its setups come first, then the other tracks' setups.
- **Values:** every value the game's setup screen offers for the car, with its range and the game's own help text (hover). Curb & Apex reads the car's limits from the game files, so values stay inside what the game allows and on its step grid. A few settings the game shows as clicks (e.g. some anti-roll bars) can only be changed in the game.
- **Edit:** change values and *Save as new setup…* (or *Save* over the setup). In the game, the new setup is in the setup screen's *Load* list for that car and track. Curb & Apex writes the file the way the game does and changes only the edited numbers.
- **AI setup engineer (Gemini):** describe what the car does; the engineer looks at the setup, the car's limits and your laps with this car on this track (lap times, and where your best lap loses time against your ideal lap), and proposes a few changes with reasons and what to try on track. Tick the ones you want, put them in the values, review, and save as a new setup. Nothing is saved before that.
- **Copy to track…:** the game lists only the current track's setups; a copy goes to the other track's folder as *"name [from track]"*.
- **Rename, notes, delete:** renaming and deleting change the game's file too.
- **Share:** *Share* exports the `.carsetup` file itself, named `<car> - <track> - <name>.carsetup`, which works even without Curb & Apex (drop it into the matching `Car Setups` folder). *Import…* puts a shared file in the right folder; if the file name doesn't say the track, you pick it.

- **Setup experiments** (Setup history → *New experiment*): test setup A against setup B on one car and track with a stint plan (A B B A by default). The result compares typical laps (median), not best laps, lists every lap left out and why, and says "inconclusive" when the gap is inside the noise. Curb & Apex never loads a setup into the game: load each one before its stint.

**Typical use:** save a setup in the game's setup screen → open it in Curb & Apex, change values or ask the AI engineer → *Save as new setup…* → in the game's setup screen, *Load* it and drive.

### Limitations

- **Loading and saving happen in the game only.** Curb & Apex does not change the car's setup while you drive and cannot pick a setup before a Race tab launch: load it in the game's setup screen. A setup edited in Curb & Apex while a session runs is in the game's *Load* list (the game reads the folder when it lists setups); Curb & Apex never changes the setup the car runs right now.
- **The game lists only the current track's setups.** Use *Copy to track…* to use a setup on another track.
- **Click settings:** some cars show a few settings as clicks (e.g. anti-roll bar 1–7) but store the real value (e.g. N/m) in the file. How clicks map to values is not in the setup files, so Curb & Apex shows these as *change in game* and does not edit them.
- **Tyre compounds** are shown as *Compound 1, 2, 3* in the game's order; the files do not store their names.
- **Names of a few settings are inferred** from the file layout, the game's own setting names and their ranges (Kunos does not document the format). Unusual settings show as *Setting x.y*. Values the game works out by itself (e.g. static ride heights) are left as they were in the file; Curb & Apex does not recalculate them.
- **The game's format may change** with a game update; Curb & Apex checks every write by reading the file back, and refuses to edit setups of a car whose limits it cannot find.
- **The AI engineer's lap split is only as good as setup recognition.** It gets your laps split by the setup they were driven on, with the one it is working on marked, but setups are recognised from pit-box readings that are not checked in game until you confirm them (Setups → Setup recognition). It also sees the tyre, brake and suspension data of the latest session on that track (see Car & setup).
- **AI advice is a suggestion.** Check the proposed changes before saving, and try them on track; the engineer explains each change so you can judge it. It rates its confidence (overall and per change) and says what the proposal rests on; it is told which readings are not checked in game and must not rely on them alone.

## Sessions tab

- **Sessions:** *By track & car* (a card per track/layout/car with your best and ideal lap) or *By date* (newest first). Each session is one row with its best lap, change against the last session or a new PB, average, consistency, laps, setup and weakest corners. Filter by track or car.
- **Session page** (click a session): a *Telemetry* tab and a *Report & targets* tab (see Session reports). Sessions under 3 laps show the basics and the telemetry. Imported laps are listed under their track and car.
- **Telemetry** (session page, and Compare): opens on the session's best lap against the ideal lap.
  - *Your lap* and *Reference* are drop-down menus: every lap of the session (and of other sessions), the ideal lap or your all-time best. *+ Add a lap* overlays up to 3 laps; ← / → steps your lap through its session.
  - *Where the time went*: the lap as one bar, a segment per corner, red where you lost time and blue where you gained it. Click a corner to zoom the charts and the map to it; the map then shows both driven lines and both brake points.
  - The corner card says what was different at entry, apex and exit, with one tip. Without a corner selected it lists your three biggest losses.
  - Charts: gap to the reference, speed, pedals (throttle up, brake down) and steering; gear, RPM and racing line on request. One cursor: hovering a chart or the map moves the cursor on every chart and the cars on the map. Drag to zoom, double-click for the whole lap.
  - All laps of the session are in a folded table under the telemetry: click one to analyse it.
- **Start hotlap:** starts that car and track in Hotlap mode with clear weather and optimum grip. Progress shows on the Race tab.
- **Compare:** up to 3 laps against a reference:
  - *my best lap*,
  - *ideal lap*, stitched together from your fastest corner segments across all sessions, or
  - any lap you choose.

  Includes delta, racing-line offset, speed, throttle, brake, steering and gear charts with a synced cursor, and drag-to-zoom (double-click resets).
- **Track map:** coloured by where you gain or lose time.
- **Corner table:** brake point, minimum speed, throttle-on point, exit speed, coasting, and line at turn-in/apex/exit against the reference. Click a corner to zoom the charts to it.
- **AI coach (Google Gemini, free tier):** add an API key under *Settings*. It sends only a compact per-corner summary, never raw telemetry. To see exactly what is sent, click "what is sent to the AI?". Follow-up questions are supported, and answers are saved per lap and reference.
- **Coach page** (Sessions → *Coach* on a track and car): a chat that knows your history there (session reports, driving style, setups, training plan), your training plan with its checks, and **AI braking points**: suggested per corner from your fastest and typical passes, checked by Curb & Apex, and applied to your brake marks only when you tick them. Every answer rates its confidence; *What is sent to the AI?* shows the full context.
- **Racing line replay** (the *Racing line replay* tab on the compare page): a camera that follows the cars, with your line drawn against the reference line. It shows:
  - the real track edges from AC EVO's track data (for tracks not in the game data: the width you have used)
  - cars drawn to scale
  - an option to colour the line by inputs (brake, partial throttle, full throttle, coast)
  - two modes: *same position* (compare inputs at the same spot) or *same time* (ghost race)

  Step one sample at a time with ← → (Shift: 10 samples), or play at 0.1×–4× speed. A compact panel shows time, delta, gap, speed, gear, RPM, pedals, steering and the line offset, plus a G-force circle and a rolling input strip.
  The ▶ next to each corner in the corner table opens the replay at that corner.
- **Racing line analysis:** for each corner, how much wider (+) or tighter (−) you were than the reference at turn-in, apex and exit. The AI coach gets these numbers too.
- **Progress** (button on each track/car): one point per day you drove it. It plots the day's best lap, plus the all-time best and ideal lap as they stood that day. It also shows how repeatable the day's clean laps were (valid laps within 7 % of the day's best).
- **Error map** (button on each track/car): where laps became invalid or ended in a spin or crash, per corner, against your clean laps there. *Warn me here* adds a low tone before that corner. Laps you restart or leave count too (only the place and speed of their first error is kept).
- **Track guide** (Race page and each track's page): early braking marks, gears and corner speeds for a track you have not driven, calculated from your laps with that car elsewhere. *Drive with guide* makes the HUD and spotter use them until your first valid lap. Estimates, not exact points.
- **Consistency** (button on each track/car): a lap-time trend and the lap-to-lap spread, per corner, of time, brake point, min speed, throttle-on, exit speed and line (one dot per lap). It also lists your "focus corners", where you lose the most time against your own fastest pass through that corner. Filter by session and include invalid laps if you want.
  - **Performance score** (0–100, *calculated*): 50 % pace (median clean lap against the ideal lap), 30 % consistency and 20 % valid laps. The formula is printed under the score. Home shows the score of your last 10 laps per track and car.
  - **Corner rankings:** for every corner, your fastest, middle and slowest pass, each a link to that lap.
  - **Driving technique** per corner, from your pedals and steering: brake application time, trail braking (braking while turning), brake release time and re-presses, apex to full throttle, throttle re-lifts, big steering reversals and small corrections ("saw"), coasting. Each shows your typical value and your fastest pass; hover a heading for how it is measured. The limits are relative to each pass (its own peak brake and steering lock), so they suit any car. Each metric can also be plotted lap by lap under *Spread per corner*.
- **Inputs on the track map:** the map in Telemetry can be coloured by time (gaining / losing) or by **inputs** (braking, coasting, part and full throttle).
- **Setup history** (button on each track/car, and *Your laps here* in the Setups tab): every setup you drove there, with dates, sessions, laps, best and typical lap, spread and conditions. A saved setup you changed between sessions is listed once per version, so changed values are never mixed. **Compare two setups** shows their lap times side by side and exactly which values differ (from the values recorded when you drove them).
- **Lap analysis** (Sessions → *Analysis*, or Ctrl+K "analysis"): where your time goes, worked out from your own valid laps without AI. The three biggest opportunities come first: how much a lap you gain by driving a corner as you already do in 1 pass out of 4, on entry, apex or exit, and what your quicker passes did differently (braking point, release, apex speed, throttle, gear). Also every corner's spread, a repeatable target lap, what made your personal best faster, and the trend across sessions. Nothing is concluded from fewer than 5 passes, and differences are labelled as associations, not causes.
- **Practice drills:** *Practise this* on a Lap analysis finding turns one behaviour in one corner into a drill with a measurable target taken from your own quicker passes. It is met by what you do in that corner on later valid laps, not by laps driven; Development shows where each drill stands and which ones may be slipping.
- **Notes, tags and corner bookmarks** on every session page; they stay on this computer and are never uploaded or sent to the AI.
- **Export/import:** share `.lap.gz` files with friends and compare against their laps.

## Workbench, car limits and the field

- **Workbench** (`#/workbench`, *Open in workbench* next to the telemetry charts, or Ctrl+K): up to 8 laps of one track, on distance or time, any channel (the 10 Hz car data too), each with its provenance badge. Worksheets of panels: line charts, XY scatter, g-g diagram (with the car's grip envelope), histograms (share of time) and a sector or corner table. Zoom a range, or pick a corner, and the scatter, g-g and histograms show only that part. Your own sheets and **math channels** (formulas such as `brk > 10 && abs(str) > 0.05`, with `d()`, `integral()`, `smooth()`, `lag()`; worked out on the page, never run as code) are kept in `data\workbench.json` and go into backups. **Export CSV** saves what is shown.
- **What the car can do** (Lap analysis): the car's **grip envelope** (the 98th percentile of combined G per 20 km/h and per direction, from your valid laps of that car on its game version; G is worked out from speed and the driven line, so it is *Calculated*), **grip use** per corner entry, middle and exit, a **simulated lap at the car's limit** on the game's AI racing line with the time each corner leaves (only shown when it beats your best; an estimate without kerbs, weight transfer, tyre temperature or fuel), **understeer** per corner phase (steering needed per curve against gentle cornering), **upshift points** (where the next gear pulls harder) and the **track width left** at turn-in, apex and exit.
- **How the field drives it** (Lap analysis): *Download the field* fetches up to 20 board laps with telemetry (one per driver, your game version); each corner then shows your typical pass against the field's spread and what faster drivers do differently. At least 5 drivers are needed; differences go with being faster, they do not prove what makes the time.
- **Drive against a board lap** (Leaderboards → Settings, off by default): P1 or the driver just ahead becomes the HUD's reference (delta, brake cues, spotter); F8 switches back.
- **Rating** (Leaderboards → My best laps): your average place per car class as a percentile (100 = P1 everywhere), over boards with 3+ drivers, with its daily history (`data\rating-history.json`). Only you see it.
- **Weekly challenge and shared setups:** one car and track per week with its own board: the best lap you drive that week counts, also when it is not your personal best (Home shows it only when sharing is on or you are signed in). Points, seasons of six weeks and past weeks are on https://curbandapex.com/challenge. Setups go with shared laps when *With my setup* is on (a **Setup** button on board rows imports one into your library; Curb & Apex never loads it into the game).
- **Corner names** (Tracks → track → Corners): a name per corner, stored by its position on the lap, so a game update that renumbers corners keeps the names (a name that no longer matches is listed to fix). Brands Hatch Indy ships named.
- **Session timeline** (session page → Timeline): laps in clock time with untimed gaps, lap times, setup changes, track temperature, tyre core and brake peaks per lap, notes, bookmarks, goals and experiment stints.

## Development (goals, challenges, achievements)

- **Goals** per track and car, checked against every lap you drive after setting one: a lap time, a number of laps within a window of a time in one session, valid laps in a row in one session, or a session consistency score (the report's formula; checked when the session ends). Curb & Apex tells you when one is met, on Home and with a desktop notification.
- **Challenges** are goals with a deadline (3 to 30 days). Curb & Apex suggests a few for your most driven cars and tracks of the last 30 days: a bit faster than your best (towards your ideal lap), laps close to your best, a longer clean run, a better consistency score. An active training plan's lap target is offered as a goal.
- **Session planner:** a car and track you drove, a goal, and a Race tab preset (or hotlap / practice with clear weather and optimum grip); Curb & Apex sets it up in AC EVO like the Race tab. Online presets are started from the Race tab.
- **Achievements:** milestones worked out from your laps, sessions, goals and race weekends, each with the day you reached it. Locked ones show how far you are. Nothing is stored for them: they follow your data.
- **Race weekends:** each race weekend started from Curb & Apex, with the sessions driven in it (by time, car and track, since the game does not say which part of the weekend a session was) and their best laps.

## Session reports

When you leave a session with at least 3 laps (one of them valid), Curb & Apex writes a report and the desktop app shows a notification. Every session in the **Sessions** tab shows its summary; *Open session* shows the full report and that session's laps. Sessions can be listed by track and car or by date.

- **Best lap and session average** (clean laps: valid and within 7 % of the session's best), and the change against your previous session and your all-time best.
- **Three best and three weakest corners:** your typical time through each corner against your fastest pass ever, with what differs on the weak ones (braking earlier, less apex speed, later throttle, running wide…).
- **Consistency:** spread of your clean laps, a 0–100 score and the least consistent corner.
- **Driving style** (with 3 or more valid laps): per corner, how your typical pass was driven against your fastest pass ever: slower on the brake, less trail braking, re-pressing the brake, later full throttle, re-lifting, extra steering corrections, more coasting. Habits that come back in several corners are listed on top. Reports written before this version get it with *Regenerate*.
- **Setup used:** every lap is stored with the setup it was driven on (see below). Several setups in one session are listed with their best laps; a wrong one can be corrected in the report.
- **Conditions:** weather, grip and time of day for sessions started from the Race tab; air and track temperature from shared memory.
- **Lap-time trend, theoretical best** (your best corners of the session put together) and **where laps went invalid**.
- **Next practice targets**, each with a number, and the next report ticks off whether you met them.
- **AI debrief** (button, Gemini): a short debrief with a plan for the next session.
- **Training plan:** *Make these my training plan* keeps the targets; every later session with that car on that track is checked against them, shown in its report and on the Coach page.
- **Save as HTML:** one self-contained file that opens in any browser, offline. Your name, Steam ID, notes and the AI debrief go in only if you tick them.

If Curb & Apex is closed or crashes during a session, the next start closes that session, writes its report and says so on Home. Every saved lap is kept.

**How the setup is recognised:** AC EVO does not say which setup is loaded, so Curb & Apex takes a fingerprint while the car stands in the pit box (tyre pressures, camber, brake bias, fuel) and matches it with your saved setups for that car and track. No match = **Standard**. These shared-memory values are not confirmed in game yet: check them once in **Setups → Setup recognition** with a saved setup loaded, standing in the pit box. Until then the report marks the setup *Unconfirmed*.

### Car & setup (session page)

What the car did in the session, from tyre, brake and suspension data Curb & Apex now records 10 times a second with every lap (laps driven before this have none):

- **Tyres:** inner, middle and outer tread temperature, core temperature and hot pressure per tyre, drawn as the four corners of the car. The spread across the tread hints at camber (outer edge hotter = more negative camber), the middle against the edges at pressure (middle hotter = over-inflated).
- **Brakes:** peak temperature per wheel and every lock-up, with the corner where it happened.
- **Suspension:** travel per wheel, how often it reaches the end of its travel (bump stops) and where, lowest ride height.
- **Balance:** front against rear slip angle while cornering, for corner entry, mid-corner and exit: understeer or oversteer, and in which corners.
- **Wheelspin** on corner exits, and a lap-by-lap table of tyre temperatures, pressures and brake peaks.
- **Setup suggestions** from these readings (rules of thumb, e.g. "mid-corner understeer: soften the front anti-roll bar"), ranked by importance. The **AI engineer** in Setups gets the same data for the latest session on that track, with the setup it was driven on.

The tyre data comes from AC EVO's own tyre block; suspension travel and slip angles from the ACC-style physics block. None of it is confirmed in game yet: **Setups → Setup recognition → Tyres, brakes and suspension** shows the live values to compare with the game's tyre screen.

**What the badges mean.** Every reading has a status: *Measured* (checked against the game), *Unconfirmed* (read from shared memory, not checked yet), *Wrong reading* (you found it doesn't match), *Not available* (the game left it empty), *Calculated* (worked out by Curb & Apex from checked readings) and *AI* (written by Gemini, with its confidence). Under **Setups → Setup recognition → Checked against the game**, mark each group (pit-box readings, temperatures, tyres, brakes, suspension) as matching the game or not. Suggestions resting on readings that are not checked are listed apart, under *Unconfirmed hints*, and are never shown as facts. Slip angles (balance, wheelspin) can't be checked, because the game doesn't show them, so balance is always shown as unconfirmed.

## Tracks tab and track data

Curb & Apex reads AC EVO's own track data straight from the game's `content.kspkg`. It reads the archive in place, read-only, and never extracts or modifies it. The game folder is found through Steam, or you can set it in *Settings*. For every track and layout this gives:

- **Map:** the game's own map drawing, shown on the *Tracks* tab.
- **Track model:** the real left/right edges, the AI ideal line, the pit lane, the start/finish line and the sector lines. These come from the game's timing gates.
- **Corners:** found from the track's shape, so T1, T2… are the same in every car. They're used in compare, consistency, the ideal lap, the HUD's corner deltas, the compare map (real track surface) and the replay.

Click a track to see a large map with the corner table (direction, angle, tightest radius) and your laps on that layout.

The archive format is community-documented (see the ACECM project's FORMATS.md) and was verified on game 0.9.1. If a game update changes it, Curb & Apex falls back to finding corners from your best lap and to the used-width band. Parsed models are cached in `data/trackcache`, and the car catalogue and thumbnails in `data/carcache`. The game's files are read when Curb & Apex starts (the game does not need to run), so after a game update restart Curb & Apex to see new cars and tracks.

## Game tab

- **Status:** whether AC EVO is running and its version, and whether live telemetry is coming in. Also whether the ACE UI App Loader and the Curb & Apex HUD are installed, and whether the HUD data feed is updating.
- **Start AC EVO:** launches the game through Steam. The same **Start** button sits next to *AC EVO isn't running* at the top of the sidebar.
- Shows the progress of a start from the Race tab or *Start hotlap*, with *Cancel*.
- **Integration health** (also Ctrl+K): game connection, telemetry freshness, recording, HUD and loader, telemetry checks and online services, each with what to do. It sends nothing.

## Tablet dash (experimental)

A dashboard and button box on a tablet or phone on your home network, instead of a separate dash app. Off by default: switch it on under *Tablet dash* in the sidebar.

- Curb & Apex serves the dash page on its own port (8090); the main app stays reachable from this PC only. A device pairs with a 6-digit PIN shown in Curb & Apex, and paired devices can be removed at any time.
- Screens **Drive** (live data), **Buttons** and **Curb & Apex**; swipe or use the wheel button to change screen.
- A button is an AC EVO action, and Curb & Apex makes sure each one has a key of its own, by itself: an action with no key, or with a key that also does something else, gets a free one (F13–F24 first) written into the game's keyboard file. The other action keeps the old key. This happens only while the game is closed, after a backup. A pressed button turns white. Keys are only sent while AC EVO is in front.
- Not yet checked in game on every action: please report what works. Design and threat model: [docs/platform/TABLET_DASH.md](docs/platform/TABLET_DASH.md).

## Mods tab

Manages the mods in `Saved Games\ACE\mods` (plus the App Loader markers in `Saved Games\ACE\Video`).

- **Install:** drop or pick a `.zip` or `.kspkg`. Zips laid out as `mods\…` or `uiresources\…`, zips of `.kspkg` packs and bare App Loader apps are detected automatically. If files already exist, you're asked before they are replaced. Installers (`.exe`) are not run; you're told to run them yourself.
- **Disable / enable:** disabling moves a mod's files to Curb & Apex's `data\mods-disabled\` and enabling puts them back. **Delete** removes them for good.
- Mods installed by hand are grouped by name ("detected"). Rename a group, or merge it into another to fix a wrong grouping.
- The ACE UI App Loader and the Curb & Apex HUD are marked "Required by Curb & Apex" and need an extra confirmation to disable or delete.
- Nothing is changed while AC EVO is running: the game crashes when a file it uses disappears.

## In-game HUD (Curb & Apex HUD)

A panel inside AC EVO, fed by this app. It shows:

- **Delta:** live delta to your **all-time best** lap (click the top line or press F8 to switch to ideal lap or session best), a bar, and a glow when you are gaining or losing right now.
- **Lap times:** predicted lap, all-time best, session best and last lap.
- **Ideal lap:** your ideal lap and how much it could gain on your best.
- **Corners:** time gained or lost in the corner you just finished, plus the next corner's reference brake (or lift) point, minimum speed and gear.
- **Brake / throttle cues:** a countdown to where the reference lap braked or lifted. After the corner it shows how many metres earlier or later you braked and got back on the throttle.
- **Track limits:** VALID, INVALID, OUTLAP, PIT, or how many tyres are out.
- **Lap saved notice,** with "NEW BEST" when you set a new all-time best.
- **Leaderboard target:** the driver just ahead of you on the online board (or P1), the predicted gap to their time and your split after each sector.
- **Leaderboard window:** a separate small window, dragged on its own, with P1–P3, the two drivers above you, you and the two below. Switch it off under *Settings → Curb & Apex HUD → Separate window*.
- **Data quality:** old or frozen data is labelled ("DATA 1.4 s OLD", "TELEMETRY STALE", "DELTA N/A"), and nothing is counted down from it.
- **Optional chips** (off by default): a post-lap summary and the spread of this session's lap times.

**HUD and cues switch:** one switch hides the Curb & Apex HUD and silences the spotter: the button at the bottom of the sidebar, **Alt+Q**, Ctrl+K, Settings or the tray menu (the desktop app can also give it a global shortcut). **HUD layouts** (Default, Minimal, Race or your own) can be switched automatically per session type with context profiles.

In the loader's settings you can change the reference key, the delta bar range (0.5/1/2 s), the next-corner line, the cues and where the brake countdown starts (100/200/300 m).
The same app also runs on the game's menu, Solo and multiplayer screens, where it carries out the Race tab's starts.

Install: nothing to do. Start Curb & Apex, then the game.
- EVO has no official app support, so the HUD runs in the community [ACE UI App Loader](https://github.com/dreasgrech/ACEUIAppLoader) (MIT). Curb & Apex ships that loader (`mod/ACEUIAppLoader`) and installs both by itself whenever the game is closed: when Curb & Apex starts, every 15 s while it runs, and right before Curb & Apex starts the game. The HUD is switched on by default; to hide it, switch "Curb & Apex HUD" off in the loader's app drawer (mouse to the right edge of the screen).
- Curb & Apex manages the loader: any `ACEUIAppLoader.kspkg` that isn't the bundled release (normal or alternate build) is replaced, and stray copies such as `ACEUIAppLoader (1).kspkg` are deleted. Each loader release is built for one game version, so if the game version (from the newest game log) differs from the one the bundled loader is for, Curb & Apex leaves the loader alone and the *Game* and *Mods* tabs say what to update: Curb & Apex when the game is newer, or AC EVO in Steam when Curb & Apex is (the new loader goes in once the game has run on the new version and is closed).
- While the game is open, a pending install waits; the *Mods* tab shows it with a red dot. A HUD removed on purpose (tray menu *Remove*, or `npm run install-mod -- --remove`), or a loader disabled or deleted in the *Mods* tab, is not put back until you install it again (Mods tab button or tray menu).
- Curb & Apex must be running.

How Curb & Apex and the game talk: the game's UI can't make network calls; any `http://` request fails inside the engine. So Curb & Apex writes data files in the HUD's folder, and the HUD reads them. Race tab starts travel in the same files.
In the other direction, the HUD writes tagged lines to the game log (`Saved Games\ACE\Logs`), which Curb & Apex follows:
- `[TrainerHUD-cmd]` for button presses,
- `[TrainerHUD-launch]` for launch progress,
- `[TrainerHUD-cat]` for game data, reassembled into `data/game-catalogue.json`.

**Important:** if the game ever fails to open one of those files (for example while Curb & Apex is writing it), AC EVO crashes. So reading and writing are time-slotted: there are 8 files, `live0.json` … `live7.json`, and time is cut into 50 ms windows. In window *w* the HUD reads only file *w mod 8*, and only in the first 20 ms. In the same window Curb & Apex writes only file *(w+4) mod 8*. The constants must match in `src/gamebridge.js` and `mod/trainerhud/trainerhud.js`. Never delete those files, or reinstall the HUD, while the game is running.

If the panel says **"Curb & Apex offline"**, start Curb & Apex; meanwhile the panel shows the game's own delta. As an alternative to the in-game panel, use the **desktop overlay**: it's built into the desktop app (tray menu), or run `npm run overlay` next to `npm start`. It is a transparent, always-on-top window, and it only works when the game runs in borderless or windowed mode. Ctrl+Shift+H hides and shows it. You can also open `http://localhost:8080/hud.html` on a second screen.

## Leaderboards (online)

Compare your laps with every other Curb & Apex driver, per track, layout and car, or per class (GT3, GT4, GT2).

- **Sending is off until you switch it on** on the Leaderboards page, and needs a **Steam sign-in** (your name on the board is your Steam name; your password goes to Steam only). Then only your best valid lap per track, layout and car is sent, and your best lap of the week on the weekly challenge's car and track, after each lap or with *Send now*.
- Each entry has the lap and sector times, air and track temperature, weather and grip (when started from the Race tab), the game and Curb & Apex versions, and light telemetry (speed, pedals, steering, gear, line every 2 m) unless you switch that off.
- Four subpages: **Boards** (pick the track, then the car; *Show me* scrolls to your row), **Popular** (the 20 car and track boards with the most drivers, your place and gap to P1 on each, and *Beat it!*, which starts a practice session there in the game), **My best laps** (your place and gap to P1 on every board) and **Settings** (Steam sign-in, sharing, *Send now*, the HUD target, the server).
- **Compare** on any board lap opens your best lap there against that driver's lap as the reference; switch *Your lap* to any of your laps. Look at a **driver's profile**, and **report** a lap that looks wrong.
- **Your data:** *Remove* takes one of your laps off the board; *Delete my online data* removes your laps, telemetry and sign-in from the server. Your laps in Curb & Apex stay.
- Each row shows its **evidence** (Legacy, Format checked, Telemetry consistent or Reviewed). A Steam sign-in proves who sent a lap, not how it was driven.
- Curb & Apex checks your places when it starts, after each lap it sends and every 2 hours. Home shows the **Leaderboard changes**, and you get a notice when someone goes past you.
- The server is a Cloudflare Worker with a D1 database (`leaderboard/`); it checks every lap it is sent. The same Worker holds the website, https://curbandapex.com (`leaderboard/site/`), where two laps can race each other in the browser (**Watch** on any board), and posts new first places and the weekly challenge to the project's Discord.

## Brake spotter (audio)

A voice or beeps count down to each braking point while you drive: "three, two, one, brake", or "lift" where you only lifted. This way you don't have to look at the HUD. Switch it on in **Settings → Brake spotter**. It's off by default.

- The braking points are the ones the HUD shows: those of its reference lap, which is your all-time best unless you switch the HUD to the ideal lap or session best. So you need at least one lap on that track and car.
- The countdown is in seconds from your current speed, not in metres. On short straights the earlier numbers are skipped. It is silent in the pits, on out laps and under ~55 km/h.
- Settings: sound (two calm team-radio voices, Orus and Algenib, or beeps), full countdown or only "brake", every point or big stops only (at least 40 km/h slower), volume, and timing (up to 500 ms earlier or later). The *Test* button plays a sample.
- Sound plays from Curb & Apex on your default Windows audio device, so it also works in VR. In the desktop app it keeps playing while the window is in the tray. When running from source in a browser, keep one Curb & Apex tab open and click on it once, because browsers block sound until you do.
- **Your own brake points:** set *Count down to* to *My brake points* and the spotter (and the HUD's "brake in N m") counts down only to points you chose, kept per track and car. Make them on each track's page under *Tracks → Brake points*:
  - **Mark with button:** set a wheel or button-box button (or a keyboard shortcut, desktop app only) in Settings, switch "Mark with button" on, and on a slow lap press it where you want to brake at full speed. Each press beeps; a press within 25 m of a point moves it.
  - **Record from my braking:** drive one full lap; every point where you start braking (brake over 10 %) becomes a brake point, replacing that car's points. A beep marks the start and the save.
  - **On the map:** drag points along the track, add one with *Add point*, set each to brake or lift, delete them, or *Fill from my best lap*.
  - Points are stored as a share of the lap, in `telemetry.db`. Wheel buttons are read through Windows' joystick API (up to 32 buttons per device).
- The voice clips are in `public/audio/spotter/<voice>/`. They were generated with Gemini text-to-speech and given a team-radio sound by `node src/tools/make-spotter-clips.js --voice Orus --radio` (and `--voice Algenib`). Only needed to remake them; it uses your Gemini key.

## Backup, export, diagnostics and updates (Settings)

- **Backup and restore:** *Back up now* writes one zip to `data\backups`: laps, sessions, reports, brake points, saved AI answers, Race tab presets and settings. Track and car caches (Curb & Apex rebuilds them), logs and disabled mods are left out. Your Gemini key and saved server passwords are left out too, unless you tick *Include my Gemini key and server passwords*. *Save as…* copies a backup elsewhere, and *Add a backup file…* brings one in from another PC.
  - *Restore* checks the backup, first makes a backup of your current data (listed as *made before a restore*; it never holds your key, passwords or sign-in), then restarts Curb & Apex and swaps the files before the database is opened. Your current secrets always win: a restore never replaces your Gemini key, a saved server password or your leaderboard sign-in (backups never hold it); it only fills in a key or password you do not have, and saved servers missing from the backup are kept.
  - Backing up and restoring are refused while you are on track, because they would stall the lap recording.
  - **Scheduled backups** (off until you switch them on): daily or weekly, only while you are not driving, never with your key, passwords or sign-in. Each one is checked after it is made, and older scheduled ones are deleted once a newer one checks out. *Verify* checks any backup.
- **Export:** laps and sessions as CSV files for a spreadsheet.
- **Diagnostics:** *Copy for a bug report* gives the version, the data and game folders, HUD and loader state, which readings are checked, and the end of the log. Your Gemini key, server passwords, driver name and Windows user folder are taken out.
- **Updates:** once a day Curb & Apex asks GitHub whether a newer version is out, and shows *Update available* with a link (a dot on Settings). It never downloads or installs anything. Switch it off with *Check once a day*.

## Data

Everything lives in `data\` (for the desktop app: next to the `.exe`; `ACEVO_DATA` overrides the location):

| File / folder | Contents |
| --- | --- |
| `telemetry.db` | laps, sessions and saved AI answers (SQLite) |
| `settings.json` | driver name, Gemini key and model, coach language, game folders, port, HUD look, brake spotter |
| `race.json` | Race tab presets, saved servers and the last setup |
| `setup-meta.json` | Setups tab notes and where each setup came from (the setups themselves are the game's files in `Saved Games\ACE\Car Setups`) |
| `game-catalogue.json`, `game-applied.json` | what the HUD read in game: track lists per session type, AI cars, the last applied settings |
| `mods.json`, `mods-disabled\`, `mod-uploads\` | Mods tab manifest, disabled mods' files, uploads in progress |
| `backups\` | your backups (zip); `restore-pending\` exists only between asking for a restore and the restart |
| `update-check.json` | when Curb & Apex last asked GitHub for updates, and the answer |
| `trackcache\`, `carcache\` | parsed track models, car catalogue and thumbnails (safe to delete) |
| `logs\`, `window.json`, `electron\` | desktop app only: log, window position, browser cache |

## Checking shared memory

The shared-memory layout comes from the community (Kunos's official document is image-only).
Open **Settings → Telemetry debug → Show live raw values** while driving, and check that these look right:
- speed
- gas and brake (0–1)
- gear
- `lapTimeMs` counting up
- `npos` going from 0 to 1 over a lap
- `x`/`z` coordinates changing
- `probe`: tyre pressures (PSI), camber (°), brake bias and air / track temperature (°C), used for setup recognition and the report's conditions (ACC's physics layout; **Setups → Setup recognition** compares them with a saved setup)
- `carData`: per wheel, AC EVO's tyre block (tread and core temperatures, pressure, brake temperature, lock-up, and the game's window values) and, from the physics block, suspension travel, slip angle and slip ratio. Used by the Car & setup report; **Setups → Setup recognition → Tyres, brakes and suspension** shows them live

If a value looks wrong, fix its offset in the `OFFSETS` table at the top of `src/shm.js`. Which groups count as checked is defined in `src/channels.js`; the driver's own checks are stored in `settings.json` (`channelChecks`), each with the game version and reader it was made with: after a game update, or when `OFFSETS` change (bump `PARSER_REV` and `OFFSETS_HASH` in `src/channels.js`), they have to be made again.
`npm run check-limits [laps]` prints the track-limit channels (tyres out, wheel positions, kerbs) of the most recent laps, to check those offsets.

## Project layout

| Path | What |
| --- | --- |
| `src/server.js` | HTTP server and API, 60 Hz telemetry loop |
| `src/shm.js`, `src/mock.js` | telemetry sources: game shared memory, simulated car |
| `src/recorder.js`, `src/db.js` | turning frames into laps (with 10 Hz car data in `data.car`), storage |
| `src/carreport.js`, `public/carsetup.js` | Car & setup report: tyres, brakes, suspension, balance, setup suggestions |
| `src/analysis.js`, `src/service.js`, `src/track.js` | resampling, corners, ideal lap, compare / consistency / progress |
| `src/trackdata.js`, `src/cars.js`, `src/kspkg.js`, `src/pb.js`, `src/bc7.js` | reading tracks, cars and thumbnails from the game's archives |
| `src/live.js`, `src/gamebridge.js` | HUD data and the file/log bridge to the game |
| `src/spotter.js`, `public/spotter.js` | audio brake spotter: when to speak (server), playing it (page) |
| `src/game.js`, `src/race.js` | game status, launch orders, Race tab |
| `src/mods.js`, `src/zip.js` | Mods tab |
| `src/setups.js`, `src/carsetup.js` | Setups tab: the game's setup files, reading / writing `.carsetup` with the car's limits |
| `src/report.js`, `src/setupmatch.js`, `public/reports.js` | session reports; recognising the setup of every lap |
| `src/ai.js` | Gemini coach, setup engineer and session debrief |
| `src/coach.js`, `public/coach.js` | Coach page: chat per track and car, training plan, AI braking points |
| `src/goals.js`, `src/achievements.js`, `src/weekends.js`, `public/development.js` | Development page: goals and challenges, achievements, race weekends, session planner |
| `src/channels.js` | which telemetry readings are checked against the game, on which game version (provenance) |
| `src/compat.js` | whether two laps can be compared like for like, with caveats (Compare, Consistency, Progress) |
| `src/health.js` | integration health on the Game page (`/api/health`) |
| `src/onboarding.js`, `public/welcome.js` | the setup guide (`#/welcome`, `/api/onboarding`) |
| `src/notes.js`, `public/notes.js` | session notes, tags and corner bookmarks (local only, `/api/notes`) |
| `src/backup.js`, `src/restore-apply.js`, `src/dataexport.js`, `src/diagnostics.js`, `src/updates.js`, `public/system.js` | Settings: backup and restore, CSV export, diagnostics, update check |
| `public/` | browser app (no build step) |
| `mod/trainerhud/` | the in-game HUD and launcher (ACE UI App Loader app) |
| `mod/ACEUIAppLoader/` | the bundled ACE UI App Loader release (unmodified zips, MIT licence, `loader.json` = loader + game version) |
| `desktop/`, `overlay/` | Electron desktop app and standalone overlay |
| `test/` | automated tests (`npm test`, built-in `node:test`) and the syntax check (`npm run check`) |

## Privacy

Everything stays on your PC. Curb & Apex contacts these services:

- **GitHub**, once a day, to see whether a newer Curb & Apex is out: one request for the project's list of releases, with nothing about you in it. Switch it off in *Settings → Updates*.
- **The leaderboard server** (Cloudflare), to show the boards. Only when you sign in with Steam and switch sending on does it get your Steam ID and name, your best laps (and your best lap of the week on the weekly challenge) with their conditions and driving aids and, unless switched off, their light telemetry. The login token is kept in `data\settings.json` and only sent over https.
- **Google Gemini**, only when you ask the AI coach or the AI setup engineer and have added your own API key: the compact per-corner summary of a lap, a summary of your history on one track and car (Coach page), or a setup's values with your description of the car and a summary of your laps on that track. Your key is stored in `data\settings.json`, which is never part of the repository or the release.

## Contributing

Bug reports, ideas and pull requests are welcome. Please open an issue first for larger changes.
`npm run seed` and `npm run mock` let you work without the game.
Before a pull request, run **`npm run verify`** (on a clean checkout: `npm ci` first). It runs, in order:

| Command | What it checks |
| --- | --- |
| `npm run check` | the syntax of every shipped script |
| `npm test` | unit tests (analysis, database migrations, file formats, setup recognition, data safety, the leaderboard against a local server) and an API smoke test with the mock car, on your Node |
| `npm run test:electron` | the same tests on the Node inside the desktop app (Electron's, 24.x) |
| `npm run test:browser` | the pages in headless Edge or Chrome: open a session, compare laps, import lap files, change a setting, keyboard navigation (skipped without a browser) |

They all use temporary folders and need neither the game, nor your `data\`, nor a network service or an AI key. The same checks are set up to run on GitHub for every push and pull request (`.github/workflows/ci.yml`).
Before a release, `npm run smoke:packaged -- --build` builds the desktop app and starts it once with scratch data and game folders (it skips when port 8080 is in use: quit Curb & Apex first). Where the test data comes from: `test/fixtures/README.md`.
Project documentation (architecture, decisions, design notes) is in [docs/](docs/).

## Support the project

Curb & Apex is free and open source. If it helps you find time on track, you can support its development on **[Ko-fi ☕ ko-fi.com/kulyk](https://ko-fi.com/kulyk)**. Thank you!

## Credits

- Shared-memory layout: [dSyncro/acevo-shared-memory](https://github.com/dSyncro/acevo-shared-memory).
- `content.kspkg` archive format: the ACECM project's FORMATS.md.
- In-game UI apps: the community [ACE UI App Loader](https://github.com/dreasgrech/ACEUIAppLoader) by dreasgrech (Andreas Grech), MIT licence. Its release is bundled unmodified in `mod/ACEUIAppLoader` together with its licence. The file/log bridge pattern was inspired by the EvoForge mod.

## License

[GNU General Public License v3.0 or later](LICENSE). You may use, modify and share this software. Distributed modified versions must stay open source under the same license.

*Assetto Corsa EVO* is a trademark of its respective owners. This project uses no game assets; it reads track and car data from your own game installation at runtime.
