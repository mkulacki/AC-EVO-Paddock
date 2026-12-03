# Telemetry roadmap (TL1–TL8)

Status: **BUILT 2026-12-02, awaiting the user's review** (the user said "do them all"). Each phase is a commit on a stacked branch: `phase/tl1-data-foundation` → `phase/tl2-corners-timeline` → `phase/tl3-workbench` (TL3 + TL4 together) → `phase/tl5-grip-gears` → `phase/tl6-lapsim` → `phase/tl7-board-refs` → `phase/tl8-challenges-setups` (from `main` via `docs/telemetry-roadmap`). Not pushed, not merged. Goal: make Paddock the best telemetry tool for AC EVO.

## Decisions applied (defaults, for the user to confirm)

| ID | Applied |
| --- | --- |
| TD0 | Default names for Brands Hatch Indy only (Paddock Hill Bend, Druids, Graham Hill Bend, Surtees, Clearways); every other layout starts empty |
| TD1 | Not decided yet: the rate probe needs a real drive. Recording stays at 60 Hz (TL1b not built) |
| TD2 | Own page `#/workbench`; "Open in workbench" on the telemetry charts (session page and Compare) |
| TD3 | `data\workbench.json`, a backup part ("Workbench sheets and math channels") |
| TD4 | Percentiles and "drivers faster here" only; no names on Lap analysis |
| TD5 | Rating shown to the driver only (Leaderboards → My best laps), history in `data\rating-history.json` |
| TD6 | Automatic rotation: the week number picks among the 8 boards with the most drivers in the last 30 days; moderators can set a week (logged) |
| TD7 | Every board; one switch "With my setup" (off by default); the game's own setups are sent as Stock |

## Left open or changed from the plan

- **TL1b** (faster recording) waits for TD1, i.e. a drive with the rate probe.
- **TL2:** the spotter still says only its countdown (the clips can't say names); lap exports don't carry names.
- **TL5:** shift points are on Lap analysis, not on the Cars page; the envelope is per car + game version across tracks.
- **TL6:** the car limit is on Lap analysis and the workbench, not on the Telemetry and Compare pages (their reference must be a real lap with pedals); the line's height is not used.
- **TL7:** the AI coach does not get the field benchmarks yet. The HUD's board-reference label (HUD 0.16.0) is unchecked in game.
- **TL8:** migration 0005 and the Worker are tested on the local board only, **not applied or deployed**: PL10 (0003, `RATE_SALT`, deploy, 0004) must go first, then a backup, 0005, deploy. Until then the challenge card stays hidden and setup sharing does nothing visible (the live board ignores the field).
- Everything that reads the game (rates, G check, timing, corner names in the HUD, the board reference) is tested on the mock car only.
The user picked these on 2026-12-02: **(1) analysis workbench**, **(2) targets from what the car can do**, **(3) learning from other drivers**, **(7) data quality**, plus **corner names per track** and a **session timeline**. Not picked, for now: live voice coaching, teams and pit wall, outside exports (MoTeC, SimHub, local API).

## Strategy

- **Data quality first.** Area 2 is built on G forces, and the `gforce` group is unverified with no way to check it in game (`src/channels.js:38`). TL1 works G out from speed and the driven line, which are verified, so everything after it has a checked basis.
- **Extend, don't replace.** The telemetry page stays the quick view. The workbench is a separate page for deep work and reuses `src/analysis.js`, `src/stats.js`, `src/compat.js`, uPlot and the track models from `src/trackdata.js`.
- **Honest numbers.** Every new figure carries a provenance badge (Measured / Calculated / Unconfirmed). Estimates such as the simulated lap say so, and say what they rest on. Nothing is concluded from too few samples.
- **No new runtime dependencies.** uPlot already does scatter (mode 2) and bars. The expression parser and the lap simulator are own code.
- **One branch per phase** (`phase/tlN-name`), with the same workflow as before: implement → `npm run verify` → browser flows → independent review → deploy to the installed app → **your approval gate**. Pushing, releasing and any leaderboard server change need your OK each time.

## Order

```
TL1 data foundation ──┬──> TL3 workbench core ──> TL4 workbench tools
                      ├──> TL5 grip and gears ──> TL6 simulated target lap
                      └──> TL7 references from the board ──> TL8 challenges and shared setups (server)
TL2 corner names and session timeline: independent, any time
```

| Phase | Area | Size | Needs you in game | Server change |
| --- | --- | --- | --- | --- |
| TL1 Data foundation | 7 | M | yes (check drive, rate probe) | no |
| TL2 Corner names and session timeline | extra | S–M | no (names: your review) | no |
| TL3 Workbench core | 1 | L | no | no |
| TL4 Workbench analysis tools | 1 | L | no | no |
| TL5 Grip and gears | 2 | M–L | no (better with real laps) | no |
| TL6 Simulated target lap | 2 | L | no (better with real laps) | no |
| TL7 References from the board | 3 | M | no | no (uses `/v1/telemetry`) |
| TL8 Challenges and shared setups | 3 | M | no | **yes** (migration + deploy) |

After TL1, the workbench (TL3/TL4), car capability (TL5/TL6) and board references (TL7) don't depend on each other, so the order is yours to pick. Suggested: TL1 → TL2 → TL3 → TL5 → TL7 → TL4 → TL6 → TL8. TL2 comes early because it is small and every later page shows corner names.

## Decisions needed (asked when the phase starts)

| ID | Question | Default if you don't care | Blocks |
| --- | --- | --- | --- |
| TD0 | Corner names: ship default names for the game's tracks, or start empty and let you name them? | Ship defaults only where we are sure (start with Brands Hatch Indy, checked 2026-11-10); you review each track's list before it ships; everything editable | TL2 |
| TD1 | Record faster than 60 Hz if the game updates faster? Doubles the lap size at 120 Hz. | Only if the probe shows ≥ 100 Hz updates, and then only pedals, steering, speed and G | TL1b |
| TD2 | Workbench: its own page, or folded into the telemetry page? | Own page `#/workbench`; "Open in workbench" from Telemetry and Compare | TL3 |
| TD3 | Where worksheets and math channels live | `data\workbench.json`, in backups, never sent anywhere | TL3, TL4 |
| TD4 | Field benchmarks: show other drivers' corner numbers by name, or only as percentiles? | Percentiles on the analysis pages; names only on Compare (as today) | TL7 |
| TD5 | Driver rating: visible to you only, or on your public profile? | You only | TL7 |
| TD6 | Weekly challenge: who picks the car and track? | Automatic rotation from the most driven combos, with an admin override | TL8 |
| TD7 | Shared setups: allowed on every board, or only on challenge boards? | Every board, voluntary per lap; stock setups labelled "Stock" | TL8 |

---

## TL1: Data foundation (area 7)

- **Objective:** know exactly how good the data is, and give area 2 a checked basis.
- **Features:**
  - **Update-rate probe:** count `packetId` changes per second on the physics and graphics blocks while driving (`src/shm.js`, `src/server.js:350`). Show the rates in Integration health and Diagnostics, and write them into `docs/platform/PERFORMANCE.md`. This answers TD1.
  - **Calculated G:** lateral G = speed² × curvature of the driven line (smoothed x/z), longitudinal G = rate of change of speed. Both use verified channels only. Each lap stores how well the recorded `glat`/`glon` agree with them. If they agree, the recorded G is labelled *Calculated-checked*; if not, later phases use the calculated G.
  - **Timing accuracy:** per lap, Paddock's lap time against the game's own last-lap time (`lastLapMs`). The difference is stored in `laps.cond`, and Integration health shows the median and worst error. A sudden jump after a game update is flagged.
  - **Guided check drive** (`#/checkdrive`): one page that walks through every confirmable group in a sensible order (pit box: setup readings; on track: temperatures, tyres, brakes, suspension, aids). It shows the live values, what to compare in the game, and *Matches / Doesn't match* buttons, reusing Setup recognition. Home shows "Check drive: 3 of 7 done" until it is finished.
  - **TL1b, only if TD1 = yes:** faster sampling of the chosen channels, with a storage forecast and the PL3 timing budget kept.
- **Files:** `src/shm.js`, `src/server.js` (probe counters), `src/health.js`, `src/diagnostics.js`, `src/analysis.js` (calculated G), `src/recorder.js` (timing difference), `src/channels.js` (new *calculated* basis for G), `public/checkdrive.js` (new), `public/home.js`, tests.
- **Acceptance:** calculated G is checked against `src/mock.js`, whose G comes from known curvature, within a stated tolerance. The timing difference is 0 on mock laps and is shown on real ones. The check drive can be finished with the mock car, except for the "compare with the game" steps. No 60 Hz loop regression (`npm run bench`).
- **Risks:** curvature from a noisy line inflates G. Use smoothing tuned on real laps and drop kerb samples (`kerb` channel). The check drive itself needs you in game.

## TL2: Corner names and session timeline

- **Objective:** speak the driver's language ("Druids", not "T2"), and see a whole session at a glance.
- **Corner names:**
  - A name per corner per track and layout, e.g. *Paddock Hill Bend*. Several corners can share one name for a complex ("Bus Stop" for a chicane's two corners).
  - Corners are found from the track's shape, so a game update could renumber them. Names are therefore stored against the corner's position on the lap (share of the lap) and matched to the nearest corner. A name that no longer matches any corner is shown on the track page to fix, never applied silently.
  - Edited on the track's page (Tracks tab, next to the corner table). Defaults per TD0.
  - Used everywhere a corner appears: telemetry, Compare, Lap analysis, reports, drills, brake points, the AI coach, the command palette, and the HUD's corner line. The HUD shows a shortened name and keeps "T2" when space is short; this needs a HUD version bump. The spotter's voice keeps its countdown, because the clips can't say names.
  - Shared with lap exports only as part of a track's name list, never mixed into lap data.
- **Session timeline** (session page, a new *Timeline* tab):
  - One strip over the session's clock time: each lap as a block (time, valid/invalid, PB, setup), with gaps for out laps, pit visits and pauses. Out laps and pit laps aren't stored, so these are shown from the time between saved laps and the recorder's pit state, labelled as such.
  - Rows under it, each optional: lap time trend, setup changes, conditions (air/track temperature), tyre and brake temperature per lap from the 10 Hz car data (with provenance badges), where laps went invalid, notes and bookmarks, drill and experiment stints, goals met.
  - Click a lap to open it in Telemetry; drag a range to compare those laps on Consistency.
- **Files:** `src/cornernames.js` (new), DB: an additive `corner_names` table (schema v5, also in backups), `src/analysis.js` / `src/service.js` (name lookup), `public/tracks.js`, `public/telemetry.js`, `public/analysis.js`, `public/reports.js`, `src/live.js` + `mod/trainerhud` (HUD name), `public/timeline.js` (new), `src/server.js` routes, tests (renumbered corners keep their names; timeline of a seeded session with a pit visit).
- **Acceptance:** renaming a corner shows the new name on every page listed above without a restart. A changed corner list in a fixture keeps the names that still match and lists the rest to fix. The timeline of a seeded session shows every lap, the pit gap and the setup change in the right places.
- **Risks:** wrong default names are worse than none, hence TD0. The HUD's corner line has little room: test it in game.

## TL3: Workbench core (area 1)

- **Objective:** a MoTeC-style analysis page where you choose what to look at.
- **Features:**
  - Page `#/workbench` (TD2), opened from Telemetry, Compare or a session with its laps already selected.
  - **Any number of laps** (cap 8 for legibility), one colour each, toggled in the legend. Laps from other sessions, the ideal lap and board laps (after TL7) can be added.
  - **Distance or time** on the x-axis. On time, laps line up at the start line.
  - **Channel picker:** every recorded channel. That covers the 60 Hz channels plus the 10 Hz car data (tyre temperatures and pressures, brakes, suspension, slip), each with its provenance badge and unit. 10 Hz channels are drawn as steps and never interpolated into fake detail.
  - **Worksheets:** named chart sets. Built-in: *Overview*, *Braking*, *Traction*, *Tyres*. You can add your own (TD3).
  - **Track map coloured by any channel**, with a legend scale. A drag-selected range on a chart highlights on the map, and the reverse. Corner names (TL2) on the map and the x-axis.
  - One cursor and zoom across charts and map, as on the telemetry page today.
- **Files:** `public/workbench.js` (new), `public/telemetry.js` (shared chart helpers moved into a module, no behaviour change), `src/service.js` (laps in bulk, decoded once), `src/server.js` route, `src/workbench.js` (worksheets file), `style.css`, browser flow test.
- **Acceptance:** 8 laps × 6 charts stay responsive (< 50 ms per cursor move with the bench data set). Switching worksheets keeps the selected laps. The telemetry page behaves exactly as before.
- **Risks:** a big page. Build it on the existing chart code, not a second chart system.

## TL4: Workbench analysis tools (area 1)

- **Objective:** the tools engineers use beyond line charts.
- **Features:**
  - **XY scatter:** any channel against any, coloured per lap, limited to the selected range or a corner. Built-in presets: the **g-g diagram** (cornering against braking/acceleration grip, from TL1 G), speed against lateral G, and steering against lateral G.
  - **Histograms:** any channel, by share of time or distance, per lap, within a selection (throttle position, steering rate, time in each gear, brake pressure).
  - **Sector and variance table:** every lap against every segment (the game's sectors, or corners by name). Best per column marked, plus theoretical best, spread and standard deviation. Click a cell to zoom there.
  - **Math channels:** a small, safe expression language with no `eval`. It has arithmetic, comparisons, `abs min max sqrt clamp`, `d()` (derivative), `integral()`, `smooth()`, `lag()` and channel names, e.g. `brk > 0.1 && abs(str) > 0.05`. Saved globally or per car, each with a unit. Usable in charts, scatter, histograms and map colouring. Errors point at the position in the formula.
  - **Export view as CSV**, the visible channels and laps only.
- **Files:** `public/workbench.js`, `src/mathchan.js` (parser + evaluator, shared by page and tests), `src/workbench.js`, tests (parser fuzz, known-answer channels).
- **Acceptance:** a math channel and its hand-computed result match on fixture laps. Bad formulas never throw on the page. The g-g diagram of a mock lap matches its known envelope.
- **Risks:** the expression language growing into a programming language. Keep it to the list above and add functions only on request.

## TL5: Grip and gears (area 2)

- **Objective:** measure what the car can do, and how much of it you use.
- **Features:**
  - **Grip envelope** per car (split by compatibility class: game version, conditions, setup if known). This is the maximum combined G by speed band and direction, from all valid laps using TL1 G. It takes a high percentile (p98), not the single highest value, so kerbs and spikes don't set it. Minimum data rules apply: no envelope from fewer than N cornering seconds per band.
  - **Grip use per corner:** for entry, mid-corner and exit of each pass, the share of the envelope you used. Shown in Lap analysis ("Druids mid-corner: 84 % of this car's grip, your best pass 93 %"), the workbench (scatter overlay) and the session report.
  - **Shift points:** per gear, acceleration against speed at full throttle on straights. Where the next gear pulls harder gives the best upshift speed and rpm. It's compared with where you actually shift ("3→4: you shift at 7,900 rpm, best at 7,400, about 0.05 s a lap"). Shown in a table per car on the Cars page and the workbench.
  - **Track width used:** distance to the game's left and right edges at turn-in, apex and exit, per corner, from the driven line and the car's width. "You leave 1.2 m on the exit of Clearways."
- **Files:** `src/capability.js` (new: envelope, grip use, shift points), `src/analysis.js` (width used), `src/opportunities.js` (grip use as a finding), `public/analysis.js`, `public/cars.js`, `public/workbench.js`, DB: an additive cache table for envelopes (schema v6), tests with mock laps of known grip.
- **Acceptance:** on mock laps the envelope, grip use and shift point match the mock car's known values within a stated tolerance. Each figure says how many samples it rests on.
- **Risks:** grip changes with aero (handled by the speed bands), tyre temperature and fuel load (shown as a confound, not modelled). Shift points need several full-throttle runs per gear; until then the figure is "not enough data".

## TL6: Simulated target lap (area 2)

- **Objective:** a target speed trace based on what the car can do, not stitched from your own corners. As far as we know, no other sim tool has this.
- **Features:**
  - **Lap simulation:** the path is the game's AI ideal line (points, curvature and the per-point radius, already parsed in `src/trackdata.js`). Grip limits come from TL5, acceleration by gear and speed from TL5, and braking against speed from your laps. A forward and a backward pass give the speed profile and lap time. Height changes are included if the line's `y` values are usable.
  - **"Car limit" reference:** the simulated trace as a reference in Telemetry, the workbench and Lap analysis. Per corner it shows the time between your typical pass and the limit, next to the existing ideal lap and repeatable target.
  - **Self-check:** if the simulation is slower than your best lap, the envelope is too conservative. Then it says "not enough data" instead of showing a target.
  - **Understeer measure:** steering needed for a given lateral G at a given speed, against the car's own low-speed baseline, per corner phase ("understeer grows on exit at Druids and Clearways"). It needs no car constants and no slip angles. If wheelbase and steering ratio turn up in the car files, a true understeer angle can come later.
- **Files:** `src/lapsim.js` (new), `src/capability.js`, `src/service.js`, `public/telemetry.js`, `public/workbench.js`, `public/analysis.js`, tests (a circle and a straight with known answers, mock track).
- **Acceptance:** analytic test tracks give the textbook times. On the mock track the simulated lap is within a stated margin of the mock car's own lap. Every display labels it *Calculated estimate* with its basis.
- **Risks:** the AI line is not the fastest line, the model ignores kerbs and track evolution, and it doesn't model weight transfer, so it is labelled an estimate. Use: "where is the most time left", not an exact lap time.

## TL7: References from the board (area 3)

- **Objective:** learn from faster drivers, even on a track you have never driven. Client only, using the leaderboard's existing light telemetry (`src/telcodec.js`: time, speed, pedals, steering, gear, rpm, line every 2 m).
- **Features:**
  - **A board lap as the live reference:** pick P1, the driver ahead of you, or any board lap as the reference for the HUD delta, brake cues and the spotter, next to best / ideal / session best. It is downloaded before the session and cached. A game-version mismatch is shown.
  - **Corner benchmarks:** download the top N laps with telemetry for the combo (or the class). Then compare your typical pass per corner with the field: brake point, minimum speed, throttle-on, exit speed and gear, as percentiles (TD4). For example, "drivers faster at Druids brake 14 m later and carry 6 km/h more to the apex". Shown in Lap analysis and the workbench. The AI coach gets it only if you allow it. Labelled as associations, not causes, with minimum N and mixed game versions left out.
  - **Driver rating:** from "My best laps" (place and gap to P1 on each board), a percentile per class and its trend over time (TD5). Computed in Paddock, no server change.
- **Files:** `src/leaderboard.js` (download + cache), `src/live.js` (board reference), `src/benchmarks.js` (new), `src/opportunities.js`, `public/analysis.js`, `public/leaderboard.js`, `public/settingspage.js`, HUD only if a new label is needed (then bump `mod/trainerhud/app.json`), tests against the local board (`npm run board`).
- **Acceptance:** with a local board seeded with known laps, the benchmarks give the known percentiles. The HUD delta against a board lap matches the delta against the same lap imported as a local lap. The leaderboard's rate limits are kept (cached, bounded downloads).
- **Risks:** few drivers on most boards at first, so the minimum-N rule will often say "not enough drivers yet". Light telemetry has no G and no car data, so benchmarks use inputs, speed and line only.

## TL8: Weekly challenges and shared setups (area 3, server)

- **Objective:** reasons to come back, and setups that come with fast laps.
- **Features:**
  - **Weekly challenge:** a car and track of the week (TD6) with its own board for that week. It appears on Home and the HUD target, and *Start* uses the Race tab practice start.
  - **Setups on board laps:** opt-in per lap (TD7). The `.carsetup` is attached with a size cap; a stock setup is labelled "Stock". *Use this setup* puts it in the Setups library through the existing import (checked against the car's limits, never loaded into the game).
- **Files:** `leaderboard/worker.js`, `leaderboard/migrations/0005_…` (new), `src/leaderboard.js`, `public/leaderboard.js`, `public/home.js`, `public/setups.js`, Worker tests.
- **Dependencies:** **PL10's migration 0003, `RATE_SALT` and Worker deploy must go live first** (`docs/platform/LEADERBOARD_TRUST.md` §9). Migrations are tested on the local board only. Applying and deploying need your approval each time.
- **Acceptance:** local board round trip (send lap + setup → download → import gives the identical file). Challenge boards close on time. Moderation (report, hide) covers setups.
- **Risks:** D1 free-tier storage. A setup is a few KB, so 100k setups are about 0.5 GB. Watch it and set a cap.

## Not in this roadmap

- **Damper-speed histograms:** need far faster suspension data than shared memory gives (car data is 10 Hz). Not feasible.
- **Opponent data, live setup apply, 3D ghost:** see `docs/platform/research/`.
- **Live voice coaching, teams / pit wall, MoTeC / SimHub / local API:** not picked on 2026-12-02. They can be added later as TL9+.
