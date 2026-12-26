# Changelog

All notable changes to Curb & Apex (AC EVO Paddock until 0.13). Newest first.

## Unreleased

### Added
- **Website: a page for the weekly challenge,** with a countdown, points, seasons of six weeks and the winners of past weeks.
- **Website: watch two laps race each other** in the browser, on any board (**Watch**): the gap, speed, gear and pedals of both, and a jump to the corners that decided it. Every race has a link to share.
- **Website: compare any two drivers on a board,** not only with first place, and copy a link to the comparison. The race page now shows the time and speed graphs too.
- **Website: setups shared with a lap can be downloaded** from the board and the weekly challenge.
- **Links to the website show their own picture** on Discord and elsewhere: track, car, lap time, driver and the shape of the track.
- **Discord:** new first places and the weekly challenge can be posted to the project's server.

### Fixed
- **Weekly challenge: your best lap of the week counts, also when it is not your personal best.** Until now the app sent only personal bests, so a driver with an older, faster lap was missing from the week's board.
- **Steam sign-in could end on "Page not found"** since the website went online (2026-12-22).

## 0.15.0-beta.1

### Added
- **Race → Online is back:** save a server (address, port, password) and join it with one click. With AC EVO closed, the game is started first. Servers and online presets saved before 0.12 are still there.

### Changed
- **The track on the lap map is now the real road, always in the same place**, from the game's own track data, and the cars and lines are shown where they were driven. Before, the map drew the reference lap as the track, so an ideal lap put together from several laps could show a break in it (seen at Spa).
- The ideal lap moves over smoothly from one lap's line to the next.
- **Replay** has its own button on the session page and above the track map; no need to choose a corner first.
- **Kerbs** are drawn on the lap map (zoomed in), the replay and the Tracks page, from the 3D track in your own AC EVO files.
- **Every car has its own shape and real size** on the lap map (zoomed in) and in the replay: seen from above, drawn from its own 3D body in the game's files, in the lap's colour. The replay starts closer to the cars.
- **Simple mode shows the whole session page**: telemetry, track map, laps, notes and every tab, without **More detail**. The buttons to Analysis, Consistency, Progress, Setup history and the other tools are there in Simple too.

### Fixed
- Settings: a HUD slider moved right after changing a layout could jump back and lose the change.

## 0.14.0-beta.1

### New name: Curb & Apex
- **AC EVO Paddock is now Curb & Apex.** Only the name changed: your laps, settings, setups, sign-in and paired tablets stay as they are. The program is now `Curb and Apex.exe`. To update, put the new files next to your existing `data\` folder and delete the old `AC EVO Paddock.exe`.
- **New logo and colours:** a curb "C", an apex "A" and a telemetry line. Cyan replaces lime everywhere: app, in-game HUD, tablet dash and icons. Mod badges are pink now, so they don't look like the new main colour.
- The in-game HUD (0.19.2) and the tablet app (1.0.3) carry the new name and look.

### Error map
- **See where your laps go wrong:** a map of every spot where a lap became invalid or ended in a spin or crash, counted per corner, with how those laps differ from your clean ones there (braking, slowest speed, full throttle). Open it from a track and car on Sessions.
- **Warn me here:** a low tone about four seconds before you brake for that corner (needs the brake spotter on).
- From now on, a lap you restart or leave also counts: only the place and speed of its first error is kept, not the lap.

### Track guide
- **Braking points, gears and corner speeds for a track you have not driven yet,** calculated from your laps with the same car on other tracks, with a plan for the first 10 laps. Open it from the Race page or a track's page.
- **Drive with guide:** the HUD and the spotter count down to early braking marks until your first valid lap, then switch to your best lap. Your own brake points are not touched.
- These are estimates. Checked on real laps, half of the braking points were more than 23 m off, so the first marks are 50 m early.

### Leaderboards
- **Only the newest AC EVO version:** the boards, Popular, Records and the in-game target now show laps from the newest version (0.10 now, with all its patches), because older laps were driven on another tyre model. "All game versions" brings the older laps back.
- **Compare two laps right on the board:** where the time goes over the lap, both speeds, and the three corners that cost the most on a small map. Your own row opens by itself, against the driver just ahead of you. *Open in Compare* still shows pedals, gears and lines.
- **Theoretical best lap and best sectors** of every board, with who drove them. Gaps to P1 and to the next driver.
- **Records:** the fastest lap of every car on every track, on its own tab.
- **Boards by driving aids:** all laps, traction control off, PRO (all aids off), and PRO with only the aids a car cannot switch off. When sharing is on, the app now also sends each lap's TC, ABS and stability control levels, and your best lap for each of these boards. Laps from before show no aids until they are sent once more, which happens by itself.

### Fixed
- **A session restarted near the end of a lap was saved as a finished lap,** with the time up to the restart. Such laps are no longer saved, ones already saved become invalid, and the leaderboard refuses them.
- **Corners were in the wrong place on tracks where the game's data has no start line** (Laguna Seca, Suzuka, Mount Panorama, COTA, some Paul Ricard layouts and Nürburgring Touristenfahrten). The app now takes the start from your first timed lap there. Corner numbers on these tracks change, so corner names, drills, bookmarks and brake points you placed on the map there may need a check.

## 0.13.0-beta.1

### New in-game HUD (Paddock HUD 0.19.0)
- **One clean panel at the top centre** with a big delta and its bar, in a slanted racing style. The rest depends on the **mode**:
  - **Push:** delta, reference and predicted lap, the brake countdown, last corner.
  - **Learn:** the corner first (big countdown, min speed and gear, last corner), small delta.
  - **Race:** last lap, delta to your best, fuel laps left; no cues.
  - **Focus:** the delta only.
- The session type picks the mode (practice, qualifying and hotlap start in Push, a race in Race). Change it from the sidebar switch or Settings.
- The old strip's parts (shift lights, pedals, speed, sectors, ideal lap and more) are still there as extras, off until you switch them on. Lap invalid and data warnings show only when they apply.

### Leaderboards
- **Popular** tab: the boards with the most drivers, your place on each and **Beat it!**

### Tablet dash
- **Every button has a key of its own, automatically.** A button whose AC EVO action has no key, or a key that also does something else (for example PgUp for both pit limiter and engine map), gets a free key (F13 to F24) written into the game's keyboard controls by itself, while AC EVO is closed and after a backup. The other action keeps the old key. The *Set up in AC EVO* button is gone.
- A pressed button turns **solid white** (light ones lime), so you always see that it was pressed. No more vibration.
- The Android app is no longer inside the zip: the dash offers it from the GitHub release (`Paddock-dash.apk`).

### AC EVO 0.10.2
- Bundles **ACE UI App Loader 0.28.1**, built for AC EVO 0.10.2 (release 122). A fresh install no longer needs the loader installed by hand. When your game is older than the loader, Paddock says to update AC EVO.

## 0.12.0-beta.1

### Simple mode (the new default)
- Paddock opens in **Simple** mode: Home, Race, Sessions, Leaderboards, Setups and Settings. Home shows your last session, one thing to fix and a big **Drive** button; a session page shows the main corner and how it went against your best, with **More detail** for the rest. The **Simple / Full** switch at the bottom of the sidebar brings every page back.

### Direct starts
- With AC EVO closed, Paddock starts the game **straight into your session** (no intro, no menus) and it opens on the pit screen. Practice works for any car, track and conditions you have driven before; a Race or Race weekend when it repeats one you started through the menus once. Everything else, and every start while the game runs, still goes through the menus.
- **Drive straight away** (Race tab, off by default): the Paddock HUD (0.17.0) presses Drive on the pit screen for you.

### AC EVO 0.10 follow-ups
- **Race tab:** AI behaviour **Safe / Balanced** (the AI strength now picks the drivers, not their pace), and **mandatory pit stops** (count, tyre change, refuelling) for timed races of 20 minutes or more.
- **Free Roam:** Paddock stays out of it completely: nothing recorded, no HUD, overlay, spotter or brake marks.
- **Bests by physics:** 0.10 reworked the tyre model, so best and ideal laps, the HUD reference, the spotter and report PBs use laps on the current physics once you have one (Settings can turn this off).
- **Setups:** BMW M4 GT3 setups saved before 0.10 are flagged (Kunos says they are incompatible).

### Setups
- **Recent sessions** at the top of Setups sets car and track in one click and opens the setup you drove there.
- **Ask the AI engineer** right on a session's *Car & setup* tab, on that session's setup, with Save / Save as new setup.

### Fixes (code audit)
- **Lap times never read "1:60.000":** an average such as 119,999.75 ms now shows 2:00.000 (Consistency, reports, exports, tablet dash).
- **Your live HUD data stays with Paddock:** other websites open in your browser can no longer read it (`/api/hud` answers only Paddock's own pages).
- **Leaderboards:** a car's class is the one most drivers' Paddock sent, not the first lap's, so one wrong lap can't move a car to another class board, and a moderator hiding it takes its vote away. Your profile, and the list of boards, read far less of the database (faster as the boards grow). Sending the same lap over and over is limited per hour.

### Tablet dash: Android app
- **Paddock dash app for Android** (25 KB, Android 7+): the tablet dash full screen with no browser bars, the screen kept on, and it **finds your PC by itself** on the home network, also when the PC's address changes. It reconnects when Wi-Fi or Paddock come back. Back on the dash shows the connection screen (to pick another PC or type an address).
- **Offered once, right after the first pairing** in a browser on Android: *Download the app*, install it, then **Open in app**. The app pairs itself (a one-time code, valid 2 minutes), so you don't enter a new PIN. In Paddock it appears as its own device, marked *app*.
- The app comes with Paddock, not from the Play Store: Android asks you to allow installing it, and may warn about an unknown app.

### Tablet dash: easier to use on a tablet
- **Button box look:** buttons coloured by what they do (pit limiter yellow, ignition red, starter green, TC, ABS, bias, maps, lights, DRS…) as pressable caps; hold buttons are marked, buttons with no key are greyed. The Drive screen says why there is no live data (menus, paused, AC EVO not running) and its rev strip flashes at the shift point.
- **Swiping works** everywhere on the dash, also across the buttons and on the top bar (before, the browser took most sideways swipes for itself). A quick flick is enough.
- **A swipe never presses a button:** tap buttons now act when your finger lifts without having moved. Hold buttons still act the moment you touch them (a swipe can't start on those).
- **Bigger top bar:** larger screen tabs and full-screen button, easier to hit while driving.
- **Vibration the moment you touch a button**, a double buzz when it did not act (for example a button with no key in AC EVO). Longer than before so a tablet motor can be felt; in the app (1.0.1) it is the app's own vibration, since Android's WebView can't vibrate. Tablets without a vibration motor stay silent.

### Removed
- **The Tests page** (and the tablet's Tests screen, the test drive and the MoTeC log check): the in-game checks are done. Readings that were never confirmed stay marked as unconfirmed; *Setups → Setup recognition* can still confirm one. Your old answers in `data\ingame-tests.json` are no longer used and can be deleted.
- **Race → Online** is gone for now: joining a server needs AC EVO running anyway, so it is quicker in the game itself. Race is Solo only. Old online presets are no longer shown; saved servers in `race.json` are left untouched.

## 0.11.0-beta.1

### Tablet dash and button box (experimental)
- **Tablet dash** (sidebar → Tablet dash, off by default): a dashboard and button box on a tablet or phone on your home network, served by Paddock on its own port (8090). Screens **Drive** (live data), **Buttons** and **Paddock**; swipe or the wheel button to change screen.
- **Pairing with a PIN** shown in Paddock (6 digits, 2 minutes, 5 tries); paired devices can be removed at any time. Only the dash page is reachable from the network; the main app stays on this PC only.
- **AC EVO keys set up for you:** a button is a game action (pit limiter, lights, wipers, …). It presses whatever key AC EVO has for it, and actions with no key get a free one (F13–F24 first) written into the game's keyboard file: only while the game is closed, after a backup, never changing a binding you made. Key conflicts are listed. Keys are only sent while AC EVO is in front.
- Not yet checked in game: whether every key press reaches AC EVO. Please report what works on the **Tests** page or in Issues.

### Start AC EVO from the sidebar
- A **Start** button next to *AC EVO isn't running* at the top of the sidebar starts the game through Steam, without picking a car or track.

### Tests page
- **Tests** in the sidebar: what to check in AC EVO that Paddock's features work there, in the order a drive goes (before you drive, starting a session, telemetry readings, the in-game HUD, spotter and brake marks, recording, after the session). Each test says what to do and what you should see; answer **Works / Doesn't work / Skip** with an optional note. Answers are kept in `data\ingame-tests.json` (a backup part) with the game, Paddock and HUD version, so after an update a test asks to be checked again. Filters (All / To check / Not working) and **Copy results** for a bug report.
- The **Check drive** is now the telemetry section of Tests; old `#/checkdrive` links open Tests.

### Tidier screens
- The **live status** ("Recording … at …") moved to the top of the sidebar, under the logo.
- The **Live switches** fold into one row of icons (lit = on, each still one click); **All** shows them with their names, the spotter points, HUD target and layout.
- Ko-fi is a small icon at the bottom of the sidebar.
- **One bar across the pages of a track and car**: Analysis, Consistency, Progress, Setup history and Coach, plus *‹ Sessions*, which opens Sessions on that track and car.
- Sessions: *Remove invalid laps* moved into a **⋯** menu on the card.
- Leaderboards: the board's *Beat it!* is a quieter button; the weekly challenge keeps the main one.

### Fixed
- **Setups saved in Paddock now show in the game.** For a car with no setups yet, Paddock used its own name for the car's setup folder ("Mazda RX7 FD") while the game only lists the folder named after the car's data ("Mazda RX-7 FD Spirit R"). New setups go into the game's folder, and setups left in the wrong one are moved there once, with their notes.
- Backups: `workbench.json` and `ingame-tests.json` were offered as backup parts but never written into the zip or restored.

### Notes
- **AC EVO 0.10.0:** cars and tracks are read from the game's files when Paddock starts, so after a game update restart Paddock to see the new cars (0.10.0 adds six). The bundled ACE UI App Loader is still built for 0.9.1: it loads the Paddock HUD on 0.10.0, but Paddock shows a warning and does not install or replace the loader until a version for 0.10.0 is released.

## 0.10.0-beta.1

### Live switches in the sidebar
- **On/off switches** in the left sidebar for what runs while you drive: the in-game HUD, the desktop overlay (desktop app) and the brake spotter with *Best lap* / *My marks*. Under **More**: mark brake points, **record laps** (a pause, new: off stops recording until you switch it on again or restart Paddock), share laps online, the HUD's leaderboard target and the HUD layout. Changes made in Settings, the game, the tray or another window show up there at once. With the sidebar folded they are lit or dim icons. *All off* (Alt+Q) stays below them.
- Hiding the in-game HUD no longer stops the desktop overlay: each has its own switch.

### Leaderboards
- **Recent laps:** the Boards page shows the latest laps sent by any driver next to *Recent changes on your boards*. Click a name for their profile, or the car and track for the board. It is read when you open the page and after your own laps were sent (no polling).
- **Beat it!** next to Track and Car opens the Race tab with that track and car picked (a class board picks the track only). The weekly challenge's start button is now *Beat it!* too.
- **The leaderboard server was updated:** the **weekly challenge** and **shared setups** from 0.9 now work, and laps carry evidence labels (*Format checked*, *Telemetry consistent*, *Reviewed*; laps stored before are *Legacy*). Moderation now has a trail, and there are rate limits against abuse.
- The Steam sign-in banner is bigger, its button starts the sign-in, and *Dismiss* hides it until Paddock starts again.

### Fixed
- Lap analysis → Biggest losses: a long corner name wrapped and overlapped the time.

## 0.9.0-beta.1

### Analysis workbench
- **Workbench** (Ctrl+K "workbench", or *Open in workbench* next to the telemetry charts): up to 8 laps of a track from any session, on **distance or time**, with any recorded channel, including the 10 Hz tyre, brake, suspension and slip data. Every channel shows its badge (Measured, Unconfirmed, Calculated). One cursor and zoom across every chart and the map; the map can be coloured by any channel and shows every lap's car at the cursor.
- **Worksheets:** Overview, Braking, Traction and Tyres, plus your own, edited on the page. Panels: line charts, **XY scatter**, the **g-g diagram** (with the car's grip envelope), **histograms** (share of time) and a **sector or corner table** with the best of your laps and their spread. The zoomed range, or a chosen corner, is what scatter, g-g and histograms use.
- **Math channels:** your own formulas, for example `brk > 10 && abs(str) > 0.05` for trail braking, with `d()`, `integral()`, `smooth()` and `lag()`. They are worked out on the page (never run as code) and kept in `data\workbench.json`. **Export CSV** of what you see.

### What the car can do (Lap analysis)
- **Grip use:** the car's grip envelope from your own laps (the most combined G it has shown at each speed, in each direction), and how much of it each corner's entry, middle and exit use: your typical pass against your fastest.
- **Simulated car limit:** a lap at the car's limit on the game's own racing line, and how much time your typical pass leaves in each corner. Shown only when it beats your best (otherwise the envelope is still too small). An estimate: kerbs, weight transfer, tyre temperature and fuel are not modelled.
- **Understeer** per corner phase, from how much steering the car needs for a curve compared with gentle cornering (no slip angles needed).
- **Upshift points:** the speed and revs where the next gear pulls harder, against where you shift, with a rough cost a lap.
- **Track width left** at turn-in, apex and exit, against the game's track edges.

### Learning from other drivers
- **Drive against a board lap** (Leaderboards → Settings, off by default): P1 or the driver just ahead becomes the HUD's reference: the delta, the brake cues and the spotter count to their lap, even on a track you have never driven. F8 switches between it and your own references. Needs their light telemetry; it is downloaded once.
- **How the field drives it** (Lap analysis): download up to 20 board laps with telemetry, then see your typical pass of every corner against the field (percentiles) and what faster drivers do differently there ("carry 5 km/h more to the apex"). Names stay on the board's own page.
- **Your rating** (Leaderboards → My best laps): your average place per car class as a percentile, with its history. Only you see it.
- **Weekly challenge** (Home and Leaderboards): one car and track a week with its own board, and *Drive it*. **Shared setups:** *With my setup* (off by default) sends the setup each shared lap was driven on (the game's own as *Stock*); a **Setup** button on board rows puts it in your Setups library. *These two need an update of the leaderboard server, which follows separately: until then the challenge card stays hidden and setups are not sent.*

### Corners and sessions
- **Corner names:** name corners on each track's page ("Druids" instead of "T2"); the names show in telemetry, reports, Lap analysis, drills, the AI coach and the HUD (short names). Brands Hatch Indy comes named.
- **Session timeline** (session page → Timeline): the whole session in clock time: laps, untimed gaps (pits, out laps), lap times, setup changes, track temperature, tyre and brake temperatures per lap, notes and goals.

### Data quality
- **Check drive** (Ctrl+K "check drive"): every telemetry reading group to check against the game in one drive, in drive order, with the live values.
- Paddock now measures **how often AC EVO updates its telemetry**, checks **every lap's timing** (the game's official time against its running timer, speed against distance) and checks **the game's G readings** against G worked out from speed and the driven line. All three are in Integration health and Diagnostics.
- The Paddock HUD is now 0.16.0 (board lap label, corner names).

## 0.8.0-beta.1

### Look and feel

- **Home opens on your last session:** the track name in big lettering, your session best, personal best and ideal lap, and the track drawn from your own best lap (it works for every track, mods too). Your car's render sits behind it when the game has one.
- **Your next session:** one card says what to do next: your goal, training plan or practice targets for the car and track, the next step with its reason behind (i), and **Practise now**. It replaces the Practice objective, Next step and Next practice targets cards, which repeated each other. Targets for your other cars and tracks still show further down.
- **(i) explanations:** long explanations on Development, Lap analysis and Leaderboards now sit behind an (i) next to a short line. Hover it or tab to it to read the whole text. Nothing was removed.
- **Track maps glow** where you clearly gain or lose time, so the eye lands there first.
- Pages slide in when you open them (switched off when Windows asks for reduced motion). Race draws a car and a track where it showed emoji. Development's suggested challenges no longer show four bright buttons at once.
- **Steam reminder:** while you are not signed in with Steam, a red strip across the top of every page says your laps are not saved to the online leaderboards, with a link to sign in. × closes it until Paddock restarts; it goes away by itself once you sign in. It doesn't show in the demo.
- **Fixed:** in the demo, the bar at the bottom covered Race's Start button. On Lap analysis, the Entry and Apex labels were cut off ("En…", "Ap…").

### Leaderboards

- **Three subpages:** Boards, My best laps and Settings, each with its own address (Ctrl+K finds them). Old board links still open their board.
- **Boards:** pick the track, then the car; the car list shows only the cars with laps on that track, with their driver counts, and the class boards ("GT3 · all cars") first. Both fields filter as you type. The last board you looked at opens again, and **Show me** scrolls to your row. The air and track temperature filters are gone (the columns stay).
- **My best laps:** your best lap per track, car and game version with its place and gap to P1 on its board, sortable by date, track and place.
- **Settings:** Steam sign-in, what is shared and when, Send now, Delete my online data, the in-game HUD target and the server address, all in one place, working as before.
- **Compare from a board** now opens your best lap against the driver's lap as the reference ("clark10's lap"), so the gap, the corners and the map show where you lose time to them. Change *Your lap* to any of your laps there; the driver's laps are listed under *Leaderboard laps* in both menus. Before, both laps were shown against your own best.
- **Fixed:** clicking Compare several times quickly stored the same board lap more than once.

### Data ownership (platform phase PL11)

- **Scheduled backups** (Settings → Backup and restore, off until you switch them on): daily or weekly, only while you are not driving, without your key, passwords or sign-in. Each one is opened and checked after it is made; older scheduled backups are deleted once a newer one checks out (backups you make or import are never deleted). A run is skipped, and Home says why, when the drive would get too full or the backups folder is inside OneDrive, Dropbox or a similar folder (unless you allow it). **Verify** checks any backup, and the card shows how fast your data grows and how long the free space lasts.
- **Crash recovery:** if Paddock is closed or crashes during a session, the next start closes that session, makes its report and tells you on Home. Every saved lap is kept; only the lap being driven at that moment is lost. Quitting the desktop app during a session now saves a lap that has just crossed the line.
- **Save a report as HTML:** one file that opens in any browser, offline, with the numbers, laps, corners and targets. Your name, Steam ID, notes and the AI debrief go in only if you tick them.
- **Try the demo** (Settings): look around Paddock without the game, with a mock car on a fictional circuit and two earlier sessions. The demo keeps its own data in `data\demo`; nothing of it reaches your laps, stats, backups or the leaderboard.

### Leaderboard integrity (platform phase PL10; needs the new leaderboard server, not deployed yet)

- **Evidence on every board row:** Legacy, Format checked, Telemetry consistent or Reviewed, with what each one means. A Steam sign-in proves who sent a lap, not that it was driven as sent; the labels never say more than what was checked. Laps already on the boards are labelled Legacy.
- **Your data:** **Remove** on your own row takes that lap (and its telemetry) off the leaderboard; **Delete my online data** removes your laps, telemetry, reports and sign-in from the server, signs you out and switches sharing off. Your laps in Paddock stay, and a removed lap is never sent again by itself. Nothing new is sent, and every sharing switch keeps its default.
- Boards no longer split when a track or car name differs only in capitals, spaces or dashes; car classes are read the same way (`gt3` is GT3).
- **Moderators:** a queue of reported or automatically flagged laps (far ahead of the field, a sector far ahead, telemetry refused, a date in the future), each lap's evidence, a trail of every action with its reason, review marks, and suspending a driver. Flags only ask a moderator to look; they hide nothing.
- The server limits sign-ins per address, moderation actions per moderator, account deletions and request sizes.
- Until the new leaderboard server is live, the new buttons say "The leaderboard server doesn't support this yet", the Evidence column shows "–", and moderators' Hide / Show keep working through the old route.

### HUD and live assistance (platform phase PL9, Paddock HUD 0.15.0)

- **One switch for the HUD and every cue:** the button at the bottom of the sidebar, **Alt+Q**, Ctrl+K → "HUD and cues", Settings or the tray menu. Off hides the Paddock HUD (in game and in the overlay) and silences the spotter until you switch them on again; it stays off after a restart and the sidebar shows it in amber. In the desktop app you can also give it a global shortcut that works while the game has the focus (none by default).
- **Old or frozen data is labelled:** the HUD says "DATA 1.4 s OLD", "TELEMETRY STALE" or "DELTA N/A", dims the numbers, and counts nothing down from them; the spotter says nothing while the telemetry is frozen.
- **HUD layouts:** apply a built-in layout (Default, Minimal, Race) or save your own look under a name. **Context profiles** (off by default) switch to a chosen layout when a time attack, race, hot stint or cruise session starts.
- **Cue timing:** how long "braked 6 m later" stays on the HUD (2–10 s, 6 s as before), and a spotter **quiet time** (0–3 s, none by default) that leaves out a word that would come too soon after the last one. Neither ever adds cues.
- **Optional HUD chips** (off until you switch them on): a post-lap summary (the lap against your reference, the corner that gained most and the one that lost most) and the spread of this session's valid lap times from 5 laps on.
- The in-game data feed now counts slow or failed writes and pauses for a second only after a write that came too close to the game's read; a disk that is just a little slow keeps the HUD up to date. After the switch or a look change every data file gets the new state within one round, and the HUD never goes back to older numbers, so it does not flash back on after you switch it off. Integration health and Diagnostics show the counters. The HUD update is installed the next time AC EVO is closed; driving-aid checks made with the previous HUD need confirming again.

### Setup experiments (platform phase PL8)

- **Setup experiments** test two setups of one car on one track: a title, your hypothesis and the outcome you expect, setup A (baseline) and B (the change) from the setups you drove there or saved for that track, and a stint plan (A B B A by default, 6 laps a stint). Start one from **Setup history → New experiment**, from Ctrl+K, or under Setups.
- Drive it in stints: **Start stint A / B** and **End stint** while you drive, or add sessions you already drove. Paddock never loads a setup into the game: load each one in the game's setup screen before its stint.
- The result compares the typical lap (median) of every counted lap, never the best lap alone, with the spread and an interval for each setup. Laps left out are listed with the reason (warm-up, invalid, another or unknown game version, recognised as another setup, other conditions, aids or session type, slow laps over 3 %). "Inconclusive" is a real answer: too few laps, a gap inside the noise, or one stint per setup. Stint order, learning, tyres, fuel and traffic are always listed as what else could explain a gap.
- A change journal (what differs between A and B, your notes), handling feedback by corner phase (entry, mid-corner, exit: understeer, neutral, oversteer), review with your decision (keep A, keep B, test again), archive, follow-up experiments, and where a saved setup came from. A game update is flagged: laps on another version don't count.
- Stints never overlap and each lap counts in one stint only; the first lap after a restart or a long pause inside a stint is a warm-up too; identical lap times are never read as a difference; a gap on laps without recorded conditions stays inconclusive.

### Practice drills (platform phase PL7)

- **Practise this** next to a finding on the Lap analysis cards turns one behaviour in one corner into a practice drill: what was observed, the numbers behind it, one exercise, a measurable target ("at least half of your newest 10 passes … at 309.5 m from the line or later"), the minimum evidence (5 passes) and a review point (10 passes). The target is what your quicker passes already do, so it moves with your latest laps.
- A drill is met by what you do in the corner, not by time or laps driven; only valid laps driven after it started, with the reading it needs and on the same recorded game version, count (laps whose version was not recorded are left out, and the drill says how many; if your newest lap has none, Practise this is disabled and says why, with a link to Integration health). A drill follows its corner by where it is, also when a new best lap renumbers the corners ("T3 (T2 when the drill started)"). Development shows your drills (one at a time per car and track), where each stands, the share of passes reaching the target before and now with the number of passes behind each, the corner time as context, and drills that may be slipping (**Revisit**, **Practise again**). At the review point: keep practising, renew the target from your latest laps, or stop.
- Lap analysis corner rows show a badge: Not enough passes, Time to find, Practising, Revisit or Steady. No AI is involved anywhere in drills.
- The laps database is upgraded once (schema v3, one new table); a copy of the old file is kept as `telemetry.backup-v2-<time>.db`. Drills are stored as goals; Home, achievements and the goal lists are unchanged.

### Lap analysis (platform phase PL6)

- **Lap analysis** page for every car and track (Sessions → **Analysis**, the Consistency page, or Ctrl+K "analysis"): where your time is, worked out from your own valid laps without AI. The three biggest opportunities come first, each readable on its own: how much a lap you can gain by driving the corner as you already do in 1 pass out of 4, whether it goes on the entry, around the apex or on the exit, what your quicker passes did differently (braking point, brake release, speed at the apex, throttle, hesitation on the throttle, exit speed, gear), kept apart from what that may mean, and links to Compare at that corner.
- Gear comparisons use only laps driven with the manual gearbox (laps where Paddock has no gearbox reading are labelled), and a card with a braking or gear finding says what the reading is (pedal position, gearbox).
- Every corner's spread of times, a **repeatable target lap** (with a rough range) next to the ideal lap, what made your **personal best** faster than the one before, and the trend **across sessions** ("faster" or "slower" only for a change of at least 0.1 s a lap or 0.03 s in a corner, beyond the noise). Nothing is concluded from fewer than 5 passes of a corner; each number shows how many laps it rests on, and differences are labelled as associations, not proven causes. Laps that cannot be compared with your newest one are left out and listed; mixed game versions, setups or aids are labelled, and you can keep only laps of the same game version or setup.
- The Consistency page's technique table has a new column, **Throttle hesitation**.

### Onboarding and usability (platform phase PL5)

- **Setup guide** (`#/welcome`): find AC EVO, check the connections, read what stays on your computer and what is optional (AI, online leaderboards, game mods: each can be skipped; skipping switches nothing on or off), drive a first session and open a first comparison. It never opens by itself: Home (before your first lap), Settings and Ctrl+K ("setup guide") offer it. Skipping game mods there tells Paddock not to install or update the HUD and App Loader in the game folder; **Settings → In-game HUD** turns that on or off at any time (on, as before, unless you change it).
- **Home** starts with your last session (with its tags and note), your practice objective (an open goal, training plan or report targets for that car and track) and one **next step** with the numbers behind it ("Why: your ideal lap is 0.51 s faster than your best…"). A line shows new personal bests of the last 30 days.
- **Session notes, tags and corner bookmarks** on every session page: what you noticed, short tags (Sessions can be filtered by one, Ctrl+K finds them) and corners to work on, listed again on later sessions with that car and track. They stay on this computer: never uploaded, not sent to the AI, not in lap files; Settings backups include them. The database is upgraded once (schema v2, new tables only); a copy of the old file is kept as `telemetry.backup-v1-<time>.db`, and Paddock 0.7 can still open the upgraded file. Deleting the last lap of a session deletes its notes, tags and bookmarks too. A laps database made by a newer Paddock is left untouched and recording is switched off; Home, Integration health and the sidebar say so and ask you to install that newer Paddock.
- **Easier to read and use by keyboard:** muted text and the light theme's timing colours have more contrast; fields show a focus ring; Ctrl + / Ctrl − / Ctrl 0 resize text (listed under `?`); pages without data say what to do next.

### Data safety (platform phase PL1)

- **Backups never hold your leaderboard sign-in** (the Steam login token and who it belongs to), not even with "include secrets". Restoring settings from a backup keeps the sign-in this install has, so you stay signed in. An older backup that still holds a sign-in restores without it.
- **A restore never loses a key or password:** your current Gemini key and server passwords always win over the backup's; the backup only fills in empty ones, and saved servers (and presets with a password) missing from the backup are kept. A current settings or Race tab file saved by Notepad (with a BOM) is read correctly; a damaged one is kept aside as `<name>.unreadable-<time>` before the restore, never silently dropped.
- **The backup made before a restore holds no secrets** (no Gemini key, server passwords or sign-in). Undoing a restore with it keeps the key, passwords and sign-in you have at that moment.
- **Diagnostics** also take out the leaderboard token and your Steam name.
- **Settings, Race tab servers and setup notes are saved safely:** written to a temporary file first, so a crash never leaves half a file. A damaged file is no longer silently replaced by defaults: it is kept next to it as `<name>.unreadable-<time>`, and the Settings page says which file it was, where the copy is and how to get its contents back (also when a file could not be read at all and saving it is refused, and then Save is switched off). The notice can be dismissed, or the damaged copy deleted from the page.
- **Lap import is checked:** a file is read within size limits, every value is checked, and a bad file gets a plain message instead of an error 500. Importing a lap that is already there is refused and names the lap you have. Exported laps no longer carry your leaderboard data (Steam id, rank).
- **Mods:** an install that fails midway puts back the files it was replacing. Zips with file names Windows reserves (`CON`, `aux.txt`, names ending in a dot) are refused.
- **Backups and mod zips** are never unpacked beyond the size they state. A backup whose database holds triggers or views (Paddock never makes them) is not restored.
- Downloads of private data (backups, lap and CSV exports, diagnostics, setups) are refused when another website asks for them.

### Compatibility and provenance (platform phase PL4)

- **Telemetry checks remember the game version.** A group you checked against the game (Setups → Setup recognition) counts only on the AC EVO version, and with the Paddock reader, it was checked with. After a game update, or a Paddock HUD update for the driving aids, Paddock asks you to check again (one click: **Still matches**). Suspension and driving-aid checks count for the car you checked them with. **Checks made with an older Paddock no longer count** until you confirm them once more, because the game version was not recorded then. A "doesn't match" stays until you undo it. While Paddock does not know the game version (AC EVO not started on this PC yet), or for the driving aids while the HUD is not installed, "Matches the game" is switched off with the reason. Going back to Paddock 0.7 shows these checks as not checked.
- **Compare tells you when laps are not like for like:** another game version, another setup (or the same file with changed values), track temperature more than 5 °C apart, other weather or grip, other driving aids, another session type, or something not recorded for one of the laps. Each point says what it changes. Temperatures and aids that look the same count as the same only once you have checked those readings against the game; until then one line says "Some readings aren't confirmed yet", with a link to where you confirm them. A lap of another car or track layout is not shown, on the Telemetry or the Racing line replay tab, until you choose **Compare anyway**. Consistency and Progress note when their laps were recorded on different game versions, setups or aids. Exported lap files carry the shared-memory reader revision with the lap's conditions.
- **Integration health** on the Game page (also Ctrl+K → "Integration health"): game connection, telemetry freshness, recording, Paddock HUD and App Loader, telemetry checks and online services, each with what to do. It uses only what Paddock already knows, sends nothing, and shows error texts without folder paths.
- The AI coach, debrief and setup engineer no longer get setup names or temperatures (also in the per-setup history) you marked as not matching the game. The replay's G-force circle is labelled unconfirmed (the game shows no G values to check against).

### Recording reliability (platform phase PL3)

- **Recording no longer pauses with a long lap history.** With hundreds of laps on a car and track, Paddock used to stop reading telemetry for seconds at the start of a session and, past 300 laps, after every lap (it re-read the whole history for the HUD's reference laps). Opening the Laps or Home page for the first time stopped it for up to half a minute with thousands of laps. That work now runs in small slices, so laps keep recording; the results are the same. The HUD keeps its references while new ones are worked out, or shows none for a moment on a new car or track.
- **Diagnostics show recording timing:** how regularly the 60 Hz loop ran, late ticks, stalls, slow pages and memory (numbers only).
- For contributors: `npm run bench` measures recording and history performance on the mock car (`docs/platform/PERFORMANCE.md`).

### Quality checks (platform phase PL2)

- For contributors: `npm run verify` runs the syntax check, the tests on your Node and on the desktop app's own Node, and browser tests of the main pages in headless Edge. A GitHub workflow is set up to run the same on every push. `npm run smoke:packaged` starts a built app once with scratch folders.
- Requirements corrected: running from source needs Node.js 22.13 or newer.
- Leaderboard: the background sending now runs on timers Paddock can stop (found through a test that failed now and then); what is sent, and when, is unchanged.

## 0.7.0-beta.1

### New: online leaderboards

- **Leaderboards** page (sidebar): lap times of every Paddock driver, per track, layout and car, with sector times, air and track temperature and the game version. Filter by game version and temperature.
- **Class boards** for GT3, GT4 and GT2: every car of the class on one board.
- **Sign in with Steam** to send laps (your name on the board is your Steam name; your password goes to Steam only). Sending is **off until you switch it on**, and then only your best valid lap per track, layout and car goes up, automatically after each lap or with *Send now*.
- **Compare with another driver:** laps carry light telemetry (speed, pedals, steering, gear, line), so any lap on the board opens in Compare next to yours.
- **Driver profiles:** every board a driver is on, with their place, wins and podiums.
- **Leaderboard target in the HUD:** a chip with the driver just ahead of you (or P1), the predicted gap to their time and your split after each sector.
- **Leaderboard window in game** (Paddock HUD 0.14.0): a separate small window next to the strip with P1–P3, the two drivers above you, you and the two below. Next to you it shows the gap to your time; a lap you drove but did not send yet already counts. Drag it on its own; switch it off under Settings > Paddock HUD.
- **Place changes:** a notice when someone goes past you, and a *Leaderboard changes* card on Home with places lost, places gained and new boards.
- Report a lap that looks wrong; moderators can hide it.

### New: Cars page

- Every car you drove: distance, time, laps, your record on each track, top speed, driving style, milestones and a few fun facts. *Drive it* opens the Race tab with that car.

### Improvements

- **Theme:** System, Dark or Light, under Settings (System follows Windows).
- **Setups:** each car's stock setups from the game are listed as *Game default*, and you can open, change and save them as your own.
- **Home:** a *Beat it* button on each record starts a practice session on that car and track straight away.
- **Telemetry:** an *Ideal line* toggle on the track map shows the game's own line (remembered); darker track edges.
- **Race:** a *Random conditions* checkbox next to Random (unticked keeps your conditions). One-click starts are a 90-minute Practice, because the game menu has no Hotlap.
- **Car & setup:** *Ask the AI engineer* opens the session's setup (or the car's game default) straight in the engineer.
- **Backups:** choose what a backup holds, with the size of each part; a restore brings back only what the backup holds.
- A Ko-fi link in the sidebar, for anyone who wants to support Paddock.

### Fixes

- Setup recognition: the right-hand wheels' camber is read with the correct sign.
- Paddock HUD: a restart in the game starts a fresh lap for the driving aids.

## 0.6.0-beta.1

### New: back to Paddock when the game closes

- When you close AC EVO, Paddock comes to the front on the session you just drove (its telemetry, report and laps). Nothing opens if no laps were saved while the game was open. Turn it off in Settings (*When the game closes*).
- Session and Compare pages: a bigger track map next to slightly narrower telemetry. A see-through race car icon, pointing the way you drive, always shows on the map (where the cursor last was), and **+ / −** zoom the map in up to 8×, following the car as you move along the charts.
- Telemetry: tick which charts to show (gap, speed, pedals, steering, gear, RPM, racing line) at the top of the card. Paddock remembers the choice.

### New: goals, challenges, achievements and race weekends

- **Development** page (sidebar, after Sessions): your goals and challenges, challenges suggested from your laps, a session planner, your achievements and your race weekends.
- **Goals** for each track and car: a lap time, laps close to a time in one session, valid laps in a row, or a consistency score. Paddock checks them against every lap you drive after setting one and tells you when one is met. A **challenge** is a goal with a deadline; Paddock suggests a few from your last 30 days of laps (and your training plan's lap target).
- **Achievements:** 28 milestones (laps, distance, variety, driving days, personal bests, clean runs, long stints, consistency, goals, race weekends), each with the day you reached it; locked ones show how far you are. Home shows the latest.
- **Session planner:** pick a car and track you drove, a goal and a Race tab preset (or hotlap / practice), and Paddock starts it in AC EVO.
- **Race weekend history:** race weekends started from Paddock, with the sessions you drove in them and their best laps.

### New: AI coach per track and car

- **Coach** page for each track and car (the *Coach* button on Sessions, or Ctrl K "coach …"): ask questions about your driving there. The coach gets a summary of your laps, session reports, driving style, setups and training plan; *What is sent to the AI?* shows it in full. Every answer rates its confidence. The chat is kept per track and car.
- **Training plan:** make a report's targets your plan (*Make these my training plan* on the report, or *Use as plan* on the Coach page). Every later session there is checked against it automatically: met or not met per session, on the Coach page and in each report.
- **AI braking points:** the coach suggests where to brake in each corner from your fastest and typical passes. Paddock checks each point (inside the corner, at most 15 m later than your fastest pass) and nothing changes until you tick points and apply them to your brake marks.
- Clearer AI errors: no key, no internet, and Gemini's free-tier limit each say what to do.

### New: setup history

- **Setup history** for each track and car: every setup you drove, each version of an edited setup apart, with its best and typical lap, spread, sessions and conditions.
- **Compare two setups:** lap times side by side, and exactly which values differ.
- The **AI setup engineer** now gets your laps split by setup, with the one it is working on marked.

### New: driving technique

- **Consistency** shows a **performance score** (pace, consistency and valid laps, with its formula), **corner rankings** (fastest, middle and slowest pass of every corner, with links) and a **driving technique** table: brake application, trail braking, brake release, apex to full throttle, throttle re-lifts, steering reversals and corrections, coasting. Each metric has its definition on hover.
- **Session report:** a **driving style** section compares your typical pass of each corner with your fastest one and names the habits that cost time. Older reports get it with *Regenerate*.
- **Telemetry:** the track map can show your **inputs** (braking, coasting, throttle) instead of where you gain and lose.
- **Home:** your records show the performance score of your last 10 laps.

### Honest data: what is measured and what is not

- Every reading now says where it comes from: **Measured** (checked against the game), **Unconfirmed** (read from shared memory, not checked yet), **Calculated**, **AI**, **Not available**.
- **Setups → Setup recognition → Checked against the game:** confirm each group separately (pit-box readings, temperatures, tyres, brakes, suspension) instead of one switch. An earlier "Readings match the game" still counts for the pit-box readings and temperatures.
- **Car & setup:** suggestions based on readings you have not checked are listed apart, under *Unconfirmed hints*, instead of as advice. Balance (understeer / oversteer) comes from slip angles, which the game does not show, so it is shown as an unconfirmed reading.
- **AI coach, debrief and setup engineer** now rate their confidence (high, medium, low) and say what it rests on; they are told which readings are not checked and must not state them as facts.

### New: backup, export, diagnostics, update check (Settings)

- **Backup and restore:** one zip with your laps, sessions, reports, brake points, AI answers, presets and settings (without your Gemini key and server passwords unless you ask). Restoring backs up your current data first and restarts Paddock.
- **Export** laps and sessions as CSV.
- **Diagnostics** to paste into a bug report, with private data taken out.
- **Update check:** once a day Paddock asks GitHub whether a newer version is out and shows a link. Nothing is downloaded. It can be switched off.

### New: Home

- Paddock opens on **Home**: what needs attention (HUD update waiting, readings not checked in game, no Gemini key, a newer Paddock…), your totals, recent sessions, the next practice targets from your latest reports, your best lap per day for the cars and tracks you drive most, and your records with the ideal lap. Everything comes from your own laps; nothing is estimated.
- Sessions is still one click away (and at the same address).

### New look: sidebar and search

- The pages are in a **sidebar** now (it collapses to icons with Ctrl+B, and by itself in narrow windows). The lime accent stays.
- **Search and commands (Ctrl+K):** pages, Settings sections, tracks, sessions, your car and track combos, cars with setups.
- **Keyboard shortcuts:** ? lists them; Alt+1…9 open the pages in sidebar order.
- Every page shows the same loading bar, and a clear message with *Try again* when something fails. Consistency without valid laps now says so instead of showing an error.

### Development

- Automated tests: `npm test` (unit tests and an API smoke test with the mock car) and `npm run check` (syntax). See README, Contributing.

## 0.5.0-beta.1

### New: Car & setup report

- Paddock now records tyre temperatures (inner, middle, outer and core), hot pressures, brake temperatures and lock-ups, suspension travel, ride height and slip angles with every lap, 10 times a second.
- A **Car & setup** tab on the session page: the four tyres with their tread temperatures, pressures, brakes and suspension; balance (understeer / oversteer) at corner entry, mid-corner and exit; wheelspin; a lap-by-lap table; and setup suggestions such as camber, pressures, brake bias, springs, anti-roll bars.
- The AI engineer in Setups gets the same data for the latest session on that track.
- The readings are not confirmed in game yet: **Setups → Setup recognition** shows them live to compare with the game's tyre screen.

### New: session reports

- After every session of 3 laps or more, a report: best lap and session average, change against the previous session and your all-time best, three best and three weakest corners (with what differs from your best pass), consistency, setup used, conditions, and next practice targets.
- Also: lap-time trend chart, theoretical best of the session, where laps went invalid, a check of the previous report's targets, and an AI debrief on request (Gemini).
- **Telemetry on the session page**, in a new layout also used by Compare: your lap (the session best by default) against the ideal lap, picked from drop-down menus; a "where the time went" bar per corner; click a corner to zoom the charts and the map (both lines and brake points shown) and read what was different at entry, apex and exit; one cursor across the charts and the map; throttle and brake in one chart. The session's laps are in a folded table below.
- A Windows notification when it is ready (desktop app); the **Laps** tab is now **Sessions**: one row per session with its summary (best lap and change or new PB, average, consistency, laps, setup, weakest corners), listed *By track & car* or *By date*. Click a session to open it: the full report and that session's laps (compare, export, delete). Sessions under 3 laps open with the basics and their laps. Older sessions get a report on request.
- **Every lap now remembers its setup.** Paddock recognises the setup from a fingerprint taken in the pit box (pressures, camber, brake bias, fuel) and matches it with your saved setups; no match is called *Standard*. It can be corrected in the report. The readings still need a one-time check in game: **Setups → Setup recognition**.

### New: brake spotter (audio)

- A voice or beeps count down to each braking point while you drive: "three, two, one, brake", or "lift" where the reference lap only lifted. Suggested in [#3](https://github.com/mkulacki/AC-EVO-Paddock/issues/3), so you can keep your eyes on the road. It also works in VR.
- It uses the braking points of the HUD's reference lap (all-time best by default). The countdown is in seconds from your current speed.
- Settings → Brake spotter: on/off (off by default), sound (two calm team-radio voices, Orus and Algenib, or beeps), full countdown or only "brake", every point or big stops only, volume, timing (±500 ms), and a Test button.
- Sound plays from Paddock on the default audio device, also while the desktop app is in the tray.
- The voice clips were generated with Gemini text-to-speech, with a team-radio effect, and ship with the app (`src/tools/make-spotter-clips.js` remakes them).

### New: your own brake points

- Set brake points yourself, per track and car, and have the spotter and the HUD's "brake in N m" count down only to those (Settings → Brake spotter → Count down to → My brake points).
- **Mark them while driving** with a wheel or button-box button (works in game and in VR) or a keyboard shortcut (desktop app). Set it by pressing it in Settings. Each press beeps, and a press near a point moves it.
- **Record them from your braking:** drive one lap and every braking point becomes a brake point.
- **Edit them on the track map** (Tracks → a track → Brake points): drag, add, delete, brake or lift, or fill from your best lap. Changes made in the game show up on the page straight away.

### Fixes

- **Game files folder found when Saved Games was moved or renamed** ([#3](https://github.com/mkulacki/AC-EVO-Paddock/issues/3)). Paddock used to assume `<user>\Saved Games\ACE`. It now asks Windows where Saved Games really is, so a moved folder like `I:\JMC\Parties enregistrées\ACE` is found. This affected installing the HUD, mods, setups and in-game features.
- New setting **Game files folder** to enter that folder by hand if needed. It accepts either the `ACE` folder or the Saved Games folder that contains it. The Settings page shows which folder is in use and warns if it doesn't exist. Changing it needs a restart, and the page offers a "Restart now" button.

### Design pass on the desktop app

- **New look:** a new colour palette with light and dark themes. Lap-time colours are now consistent: purple for best, green for session best, yellow for slow, blue for faster and red for slower. The accent colour is lime green, and the Mods tab has its own teal.
- **Fonts work offline:** the Barlow and Barlow Condensed typefaces are now bundled with the app (`@fontsource`) and no longer load from Google Fonts.
- **Laps list:**
  - Click any lap row to compare it with your best lap. Click the best lap to compare it with the ideal lap.
  - New "Session best" badge marks the fastest valid lap of each session.
  - The Driver column only shows when laps from more than one driver are listed.
  - Session headings read like "Practice on Sat 14 Nov 2026, 12:30, 8 laps".
  - The car/track actions are in their own row: Start hotlap is now the main button, and Compare selected sits with the reference picker.
  - The global "Remove invalid laps" button above the list was removed. The per car and track "Remove invalid laps" button stays.
  - "vs best" was removed from each row (clicking the row does that) and "vs ideal" became "Ideal".
- **Compare view:** clearer chart titles with units shown as a subtitle (for example "Gap to reference, in seconds, rising means losing time"), and a cleaner "The ideal lap joins your best sectors" panel.
- **Status bar:** the game status is in plain words ("AC EVO isn't running", "AC EVO is in the menus", "On track", "Watching a replay"). When recording it shows "Recording <car> at <track>, <time>".
- **Restart Paddock** moved from the "Developer: restart" header button to a card on the Settings page.
- **Wording:** text across the app (Laps, Compare, Consistency, Progress, Tracks, Garage, Setups, Race, Mods, Game, Settings) now uses plain sentences instead of `·` separators and shorthand like "vs", "+ =" and "−". Badges are capitalised ("Best", "Off", "Detected", "Imported").
- Gemini models in Settings are listed by name with the model ID in brackets.
- **Running from source:** `start.bat` now runs `npm install` again whenever `package-lock.json` changes, not only on first run. If you start Paddock by hand, run `npm install` once after updating so you get the new font packages. Release zip users don't need to do anything.
- Accessibility: added labels to icon-only buttons (export, delete) and to the lap selection checkboxes.

## 0.4.0-beta.1

- Paddock HUD redesign: broadcast-style top strip, every part selectable.

## 0.3.0-beta.1

- ACE UI App Loader is bundled and managed automatically.
