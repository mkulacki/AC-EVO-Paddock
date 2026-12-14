# Feature inventory

Audited 2026-11-17 against `main` = `de836d2` (v0.5.0-beta.1). It compares the requested capability list with the code.
Refreshed 2026-11-24 for platform phase PL0 at `be3b5ef` (0.7.0-beta.1): the statuses below reflect P1–P10 and 0.7.0; see "Platform baseline (PL0)" at the end for the PL1–PL11 view.

Status key: **Done** = implemented · **Partial** = implemented in part · **Missing** · **Broken** · **Refactor** = works but needs restructuring · **Not feasible** = cannot be done with the available data or infrastructure.
"Unverified" means the feature exists, but its input channels are not confirmed in game.

## Already in the app (not in the requested list, kept as is)

Race tab (Content-Manager-style launcher: practice, hotlap, quick race, race weekend, presets, random; online join removed 2026-12-14), in-game Paddock HUD (delta, cues, corners, track limits), audio brake spotter, own brake points, Mods tab (mod manager), bundled ACE UI App Loader management, Tracks tab (EVO-native track models), desktop overlay, lap export/import, Cars page (0.7.0), online leaderboards with Steam sign-in, class boards, driver profiles, HUD leaderboard target and in-game board window (0.7.0, opt-in), System/Dark/Light theme switch (0.7.0).

## User interface and experience

| Capability | Status | Where / note |
| --- | --- | --- |
| Motorsport engineering-cockpit design | Done | `style.css` "pit-wall timing screen" design system (0.5.0 design pass) |
| Dark graphite interface | Done | dark first; System / Dark / Light switch in Settings (0.7.0) |
| Orange accent | Decided: lime (D1) | the user kept the lime accent |
| Consistent typography/spacing | Done | Barlow / Barlow Condensed, type scale tokens |
| Reusable component library | Partial | CSS classes are shared; no JS component helpers for cards, states and tables beyond `util.js` |
| Sidebar navigation | Done (P4) | collapsible icon rail |
| Responsive layouts | Done for desktop (P4) | rail below 900 px, checked at 860/1024 px |
| Customizable dashboard widgets | Missing | no dashboard yet. Deferred: low value for the cost |
| Global search | Done (P4) | command palette, Ctrl+K |
| Keyboard shortcuts | Done (P4) | ? list, Alt+1…7, Ctrl+B, Ctrl+K |
| Command Center (palette) | Done (P4) | |
| Loading/empty/error states | Done (P4) | router loading bar + error card; shared helpers |

## Driver dashboard

| Capability | Status | Note |
| --- | --- | --- |
| Driver performance overview | Done (P5) | Home |
| Recent sessions | Done | Sessions tab, by date |
| Performance trends | Done | Progress page per combo; report lap-time trend |
| Personal records | Done (P5) | Home → Your records |
| Driving consistency | Done | Consistency page, 0–100 score in reports |
| Session summaries | Done | session reports |
| Important warnings | Done (P5) | Home → Needs attention |
| Recommended next actions | Done (P5) | Home → Next practice targets |

## Telemetry engineering

| Capability | Status | Note |
| --- | --- | --- |
| Session analysis | Done | session page: telemetry, report, Car & setup |
| Driver performance score | Partial | consistency score only; no overall score |
| Driving style analysis | Missing | channels exist (thr/brk/str at 60 Hz) to measure trail braking, release, throttle pickup and steering corrections |
| Corner-by-corner rankings | Done (PL6) | best/weakest 3 per session, focus corners on Consistency; Lap analysis page (`#/analysis`) ranks every corner by its repeatable gain |
| Session timeline | Done (TL2) | session page → Timeline: laps in clock time, untimed gaps, setup changes, conditions, tyre/brake per lap, notes, goals, stints |
| Speed & braking analysis | Done | corner table, charts |
| Throttle & steering analysis | Done | charts + corner metrics (throttle-on, coasting) |
| Telemetry comparison | Done | Compare (up to 3 laps vs best/ideal/any) |
| Driving heatmaps | Done (TL3) | map coloured by delta or inputs on Telemetry; the workbench map is coloured by any channel |
| Performance progression | Done | Progress page |
| Ghost & replay | Done (desktop) | racing-line replay with same-time ghost mode. An in-game ghost car is **not feasible**: the game has no API to draw one |

## AI driving coach (Gemini, user's key)

| Capability | Status | Note |
| --- | --- | --- |
| Post-session engineer report | Done | AI debrief button on the report |
| Personalised training plans | Done (P8) | a report's measurable targets saved as the combo's plan, checked against every later session |
| Technique analysis | Done (P6) | per-corner brake/trail/release/throttle/steering metrics, corner rankings, inputs map layer, report style section, performance score |
| Braking-point recommendations | Done (P8) | AI suggestions per corner, validated (zone, ≤ 15 m later than the fastest pass), applied to brake marks only after review |
| Corner entry/exit analysis | Done | corner card entry/apex/exit + coach |
| Setup vs driving issue analysis | Partial | setup engineer + Car & setup rules, on **unverified** channels; laps split by setup since P7 |
| Telemetry-aware chat | Done (P8) | Coach page: chat per track + car with reports, style, setups and plan as context; per-lap follow-ups as before |
| Improvement recommendations | Done | coach, debrief, targets |
| Confidence indicators | Done (P2) | provenance badges, unconfirmed hints kept apart, AI confidence on every answer |

## Garage and car setup

| Capability | Status | Note |
| --- | --- | --- |
| Car profiles | Done | garage with the game's spec sheet (Race tab) |
| Setup management | Done | Setups tab, edits the game's `.carsetup` within the limits |
| Setup history | Done (P7) | Setup history page per track + car, versions of edited files apart |
| Setup experiments | Done (PL8) | A/B stints of two setups per track + car (`#/experiments`, `#/experiment`), result from typical laps with exclusions and confounds, "inconclusive" when the laps can't tell; never loads a setup into the game |
| Setup version comparison | Done (P7) | compare two setups: lap times and exactly the values that differ |
| Performance comparison per setup | Done (P7) | best and typical lap, spread and conditions per setup across sessions |
| Import / export / portable sharing | Done | `.carsetup` share/import |
| Setup recommendations | Done (unverified) | rules + AI engineer; inputs unverified |

## Driver development

| Capability | Status | Note |
| --- | --- | --- |
| Personal goals | Done (P9) | lap, window, streak, consistency per track + car, checked against later laps |
| Achievements | Done (P9) | 28 milestones recomputed from the data (D3 = yes) |
| Challenges | Done (P9) | goals with a deadline; suggested from the last 30 days |
| Training plans | Done (P8) | see AI coach; the plan's lap target is offered as a goal |
| Practice drills | Done (PL7) | one behaviour in one corner from a Lap analysis finding: exercise, measurable target, minimum evidence, review point; met by behaviour; revisit when slipping; corner mastery badges; no AI |
| Session planner | Done (P9) | combo + goal + Race tab preset / hotlap / practice, started in game |
| Direct starts | Done (2026-12-14, feature/direct-start) | with AC EVO closed, Paddock starts it with `-startup_season=paddock_start`, straight into the session (no intro, no menus), from the game's own saved session files (`src/seasons.js`); Practice is built from kept parts, Race / Race weekend only repeat a setup started before; else the HUD's menu route; optional "Drive straight away" (HUD presses Drive on the pit screen) |
| Race weekend history | Done (P9) | weekends started from Paddock, sessions grouped by time, car and track |
| Progress tracking | Done | Progress + report target checks |

## Application management

| Capability | Status | Note |
| --- | --- | --- |
| Backup & restore | Done (P3) | Settings → Backup and restore |
| Scheduled verified backups | Done (PL11), off by default | daily / weekly, integrity check + counts, retention of scheduled backups, free-space and synced-folder skips, storage forecast (`docs/platform/DATA_OWNERSHIP.md`) |
| Crash recovery | Done (PL11) | an interrupted session is closed at the next start with its report; Home notice |
| Report file | Done (PL11) | session report → Save as HTML (offline, private by default) |
| Demo | Done (PL11) | Settings → Try the demo (own `data\demo`, mock car, banner) |
| Data export | Done (P3) | laps/sessions CSV + per-lap `.lap.gz` |
| Automatic updates | Done (P3, check and notify) | daily GitHub check, link to the release; no auto-install (user's choice) |
| Diagnostics | Done (P3) | Settings → Diagnostics, redacted |
| App health information | Partial | as above, spread over three pages |
| Error reporting | Done (P3) | "Copy for a bug report" (redacted) |

## Engineering

| Item | Status |
| --- | --- |
| Automated tests | Done (P1, extended PL1–PL3, TL1–TL8): `npm test` 500/500, `npm run check` 188/188, `npm run test:browser` 28/28, `npm run test:electron` 498+/498+ (2026-12-03); one command `npm run verify` |
| Lint / type checks | `node --check` only; TypeScript evaluated and not adopted (D-PL2-1). CI workflow `.github/workflows/ci.yml` added in PL2, not yet run on GitHub |
| `src/server.js` router + loop + orchestration in one file | Refactor (gradual) |
| Shared-memory offsets for car data and setup fingerprint | **Unverified in game** (check drive, now the telemetry section of Tests `#/tests`, TL1). Exception: **lateral and longitudinal G are checked by calculation** on the driver's real laps (49 of 49 agree with G worked out from speed and the driven line on AC EVO 0.9.1, 2026-12-03; lateral sign mirrored) |
| Broken features found in the baseline | None. All main endpoints return 200 with seeded mock data |
| Recording performance | PL3 (2026-11-24): bounded timing in Diagnostics (`src/perf.js`), long-history work in slices, `npm run bench` + `docs/platform/PERFORMANCE.md`; real shared-memory timing unverified |
| Tested runtime = shipped runtime | Yes since PL2: `npm run test:electron` runs the suite on Electron 44 / Node 24.22.2 (214/214); `npm run smoke:packaged` starts the built app |
| Data quality (TL1) | Done: game update-rate probe (not measured on a real drive yet: TD1 open), per-lap timing check, G check by calculation (`src/gcalc.js`, `src/rateprobe.js`, `src/dataquality.js`), check drive page |

## Platform baseline (PL0, 2026-11-24)

How the platform plan PL1–PL11 (a local operator plan, not in the repo; phase scopes are summarised in `docs/platform/BACKLOG.md`) maps onto what exists. "Extend" = build on the named phase's code, no parallel implementation.

| Plan area | Existing base | Status at PL0 |
| --- | --- | --- |
| PL1.1 credential-safe backups | P3 `src/backup.js` `stripSecrets` | Partial: Gemini key and server passwords stripped; leaderboard token **not** (PL0 report) |
| PL1.2 lap import hardening | `src/server.js` `/api/laps/import` | Partial: format check only; no size, schema or range limits |
| PL1.3 adjacent boundaries | `src/zip.js`, `src/mods.js`, `src/setups.js`, `src/restore-apply.js`, `src/diagnostics.js` | Partial: path traversal guarded; extraction size and partial-overwrite gaps |
| PL2 CI, browser tests, packaged smoke | `test/*.test.js`, headless-Edge screenshots done by hand | Missing: no `.github/workflows`, no scripted packaged smoke test, no `npm run verify` |
| PL3 recording performance | 60 Hz loop in `src/server.js` | Missing: no measurements, no `docs/platform/PERFORMANCE.md` |
| PL4 compatibility and provenance | P2 `src/channels.js`, laps `cond` (game + Paddock version + reader) | Done (PL4): version-aware checks (verified / unverified / unsupported), comparison classes on Compare with caveats and an incompatible gate, "Mixed laps" on Consistency/Progress, integration health panel on the Game page |
| PL5 onboarding | P4 shell + palette, P5 Home | Done (PL5): setup guide `#/welcome` (opens by itself only for a new driver; AI, online and mods skippable), Home "now" row (last session, practice objective, recent progress, next step with evidence), session notes, tags and corner bookmarks (schema v2, local only), tag filter on Sessions, palette finds tags and bookmarks, accessible colours (contrast test), focus rings on fields, empty states with actions |
| PL6 actionable analysis | P6 technique metrics, report, Consistency | Done (PL6): Lap analysis page with the top three opportunities (entry/apex/exit split, braking, brake release, throttle hesitation, gear), corner distributions, repeatable target lap next to the ideal, PB explanation, session trends; `docs/platform/ANALYSIS.md` |
| PL7 structured practice | P9 goals, P8 training plans, PL6 findings | Done (PL7): practice drills (goals of kind `drill`, schema v3) with the six-part prescription, before/after evaluation, review point, revisit suggestions, corner mastery and a progress summary on Development; `docs/platform/PRACTICE.md` |
| PL8 setup experiments | P7 setup history and comparison | Done (PL8): A/B experiments (schema v4) with hypothesis, expected outcome, ABBA stint plan, live or past-session stints, change journal, handling feedback by corner phase, matched conditions (PL4 compat), counted/left-out laps with reasons, medians, spreads and intervals, an explicit inconclusive result, confounds, review/archive, follow-ups and setup ancestry, patch warnings; never applied to the game; `docs/platform/EXPERIMENTS.md` |
| PL9 HUD and live assistance | `src/live.js`, `src/gamebridge.js`, `mod/trainerhud` 0.15.0, `src/spotter.js`, `src/assist.js`, `src/hudlayouts.js` | Done 2026-11-25: layouts and context profiles, freshness / invalid-data labels, spotter quiet time, cue result time, post-lap summary and lap-time spread (off by default), kill switch, bridge counters and back-off; audit and stress results in `docs/platform/HUD_BRIDGE.md`. Not verified in game |
| PL10 leaderboard integrity | `leaderboard/worker.js` `checkLap`, rate limit, reports + moderator hide | Partial: no written trust model, no verification tiers or audit trail |
| PL11 data ownership | P3 backups (manual + before-restore), CSV/`.lap.gz` export | Done in PL11 (2026-11-25): scheduled verified backups, retention, forecast, crash recovery, report file, demo; local API, plugins, sync, signed updates and animation export are design only (`docs/platform/EXTENSIBILITY_DESIGN.md`) |

## Telemetry roadmap (TL1–TL8, 2026-12-02/03)

| Capability | Status | Where / note |
| --- | --- | --- |
| Analysis workbench (any channel, distance/time, up to 8 laps) | Done (TL3) | `#/workbench`, `src/workbench.js`, `public/workbench.js` |
| Scatter, g-g, histograms, sector table, math channels, CSV | Done (TL4) | workbench panels; `public/mathchan.js` (no eval) |
| Grip envelope, grip use, shift points, track width left | Done (TL5) | Lap analysis → What the car can do; checked on real Brands Hatch Indy laps (shift 3→4: best 147.5 km/h, driver 146.9) |
| Simulated car limit, understeer per corner phase | Done (TL6) | Lap analysis + workbench; real laps: 48.70 s against a 50.97 s best |
| Corner names, session timeline | Done (TL2) | Tracks → Corners; session page → Timeline; Brands Hatch Indy default names |
| Board lap as HUD reference, field benchmarks, rating | Done (TL7) | Leaderboards → Settings; Lap analysis → How the field drives it; My best laps. HUD 0.16.0 label unchecked in game |
| Weekly challenges, setups on board laps | Built, **server not deployed** (TL8) | migration 0005 + Worker, local board only; needs PL10 first |

## Sidebar Live switches and sign-in banner (2026-12-04, unreleased)

| Capability | Status | Where / note |
| --- | --- | --- |
| Live switches in the sidebar: in-game HUD, desktop overlay (desktop app only), brake spotter + Best lap / My marks | Built | `public/switches.js`, `src/switches.js`, `GET/POST /api/switches`; in-game HUD off = `settings.hudGameOff` (the bridge sends `{off: true}`; the overlay keeps its data) |
| More switches: mark brake points, record laps (pause), share laps online, HUD target, HUD layout | Built, to be trimmed by the user | the "More/Less" fold is remembered per browser; a pause is memory only (every start records again) and shows amber in the status line |
| "All off" (the PL9 kill switch) under the Live switches | Built | holds HUD, overlay data and every cue off whatever the switches say; switches show as held |
| Icon rail: switches as lit / dim icons | Built | choices (target, layout, spotter points) hidden in the rail |
| Leaderboards → **Beat it!** next to Track and Car (and on the weekly challenge) | Built | `GET /api/race/resolve` (game names → catalogue ids), `#/race?track=&layout=&car=`; class boards pass the track only |
| Leaderboards → Boards: "Recent changes on your boards" and **Recent laps** (the 8 latest laps any driver sent) side by side | Built, server deployed 2026-12-05 | `GET /v1/recent` (worker, by id, cached 60 s), `GET /api/board/recent` (Paddock keeps it 60 s; read on opening the page and after own laps were sent, no polling); an older server shows "does not have this list yet" |
| Steam sign-in banner: big, red, every page, *Sign in with Steam* starts the sign-in, *Dismiss* until Paddock starts again | Built | `public/app.js` `steamBar`; dismissal kept against `/api/status` `startedAt` |

## UI cleanup and Tests page (2026-12-05, unreleased)

| Capability | Status | Where / note |
| --- | --- | --- |
| Tests page: in-game checklist, Works / Doesn't work / Skip + note, per game / Paddock / HUD version, filters, Copy results | Built | `public/tests.js`, `src/ingametests.js`, `GET/POST /api/ingametests`, `data\ingame-tests.json` (backup part); embeds the check drive (`public/checkdrive.js` `mountCheckDrive`); `#/checkdrive` redirects |
| Sidebar: status under the logo, Live switches folded to an icon row (`side.liveOpen`), Ko-fi as an icon | Built | `public/index.html`, `public/switches.js` |
| Combo bar across Analysis, Consistency, Progress, Setup history (+ experiments), Coach; Sessions takes `?track=&car=` | Built | `public/app.js` `comboBar` |
| Sessions ⋯ menu (remove invalid laps); board Beat it! as `button.go` | Built | `public/sessions.js`, `public/leaderboard.js` |

## AC EVO 0.10 follow-ups (2026-12-14, feature/evo-010, unreleased)

| Capability | Status | Where / note |
| --- | --- | --- |
| Race tab AI behaviour Safe / Balanced (game value `Normal`; 0.9's `Preview` mapped to it); strength explained as driver selection | Built, in-game check pending | `src/race.js` `aggressionId`, Tests `race-ai-behaviour` |
| Mandatory pit stops (count, tyre change, refuelling) for races on time of 20 min or more | Built, in-game check pending | `src/race.js` `pitPlan`, Tests `race-pitstops` |
| Free Roam: Paddock stays out (no recording, HUD, overlay, spotter, brake marks) | Built, in-game check pending | `src/freeroam.js` (log scene line + traffic.roadcache, telemetry name fallback), Tests `rec-freeroam` |
| Physics eras: bests, ideal laps, HUD reference, spotter, report PBs from the current physics (0.10 tyre model) once there is a lap on it; Home records labelled; setting `eraBests` | Built | `src/eras.js`, `src/service.js` `comboSteps`, `src/report.js` |
| BMW M4 GT3 setups saved before 0.10 flagged on Setups | Built | `src/eras.js` `SETUP_RESETS` |
| DRS button tone on the tablet dash | Built | `src/dash.js` (action 1704) |
| The game's MoTeC logs compared with Paddock's laps (tyres, pressures, brakes, suspension, slip, G) on Tests | Built, untested on a real log (needs Telemetry Laps > 0 in the car setup) | `src/motec.js`, `GET /api/motec` |

## Online join removed (2026-12-14, feature/remove-online, unreleased)

| Capability | Status | Where / note |
| --- | --- | --- |
| Race → Online (saved servers, direct address, Join) | Removed (user decision: pointless while the game must be started to see servers; may come back) | Solo only on Race; `/api/race/servers` and online orders gone. Saved servers already in `race.json` are kept and still treated as secrets by backups, restores and diagnostics. The HUD's dormant join code (`launchMp`) is unchanged |
| Online server browser (the game's full server list, allowed-car pick, setup hint in the pit, HUD 0.18.0) | Shelved, not merged | branch `feature/online-browser` (commit 63bcc1d) |

## Test & approve (2026-12-14, feature/test-approve, unreleased)

| Capability | Status | Where / note |
| --- | --- | --- |
| Guided test drive: "Paddock test" setup (game default + game telemetry log), steps that tick themselves | Built | `src/testdrive.js`, `public/tests.js` mountTestDrive, `GET/POST /api/testdrive` |
| Automatic approval: pit-box readings from the loaded setup file; tyres, brakes, suspension, slip, temperatures, TC/ABS from the game's MoTeC log (2 laps, none differing); never rejects | Built, untested on a real log | `src/autoverify.js`, `channels.confirmAuto` (method "automatic: ..."), new MoTeC comparisons in `src/motec.js` |
| Feature tests Paddock answers itself (HUD installed, lap timing, session report) | Built | `src/testlist.js` `auto`, `ingametests.autoSet` (by: paddock) |
| Tablet dash Tests screen: what needs the driver, Works / Doesn't work / Skip | Built | `public/dash`, `GET /api/tests`, action `{paddock: 'test'}` |
| Assists group can be confirmed on the page | Built (was missing) | `public/checkdrive.js` |
| Temporary: the user will ask to remove the Tests page once every test is done | Decided | no release gate |

## Simple mode (2026-12-14, feature/simple-mode, unreleased)

| Capability | Status | Where / note |
| --- | --- | --- |
| Simple / Full switch (Simple is the default) | Built | `#modeSw` at the top of the sidebar; `localStorage ui.mode`; `html.simple` hides `[data-full]`, Full hides `[data-simple]` (public/index.html, style.css, simple.js) |
| Fewer pages in Simple | Built | Home, Race, Sessions, Leaderboards, Setups, Settings; Alt+1…9 follow the visible pages (palette.js `visibleNav`); Ctrl+K still finds every page |
| Home in Simple: last session, one thing to fix, Drive | Built | home.js `simpleHtml`; `mountOneThing` (simple.js) shows the top corner from `/api/analysis` |
| Session page in Simple: main corner, against your best, More detail | Built | reports.js; links with `notes`, `tab`, `laps` or `c` open the detail at once |
| Analysis / consistency / progress buttons hidden in Simple | Built | style.css `html.simple … :has(> button)` |
