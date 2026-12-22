# CLAUDE.md: Curb & Apex

Notes for Claude Code sessions on this repo. The README covers features and architecture; this file covers **how to cut a release** and what must never be published.

- Repo: https://github.com/mkulacki/curb-and-apex (public, GPL-3.0-or-later)
- First release: `v0.1.0-beta.1` (2026-11-11), a GitHub **pre-release** with a portable win64 zip.

## Never publish

- `data/` holds laps (`telemetry.db`), `settings.json` (the user's **Gemini API key** and driver name), `race.json` (saved online server **passwords**) and caches. It is gitignored. Never force-add it, and never let it end up inside `dist/` or the release zip.
- `node_modules/`, `dist/`, `release/`, `*.log`, `.env*`, `.vscode/` and `.claude/` are gitignored too.
- Commits use the GitHub noreply email `5887982+mkulacki@users.noreply.github.com` (set in the repo-local git config). Never use a personal email.

## Names to keep (protocol IDs)

The app was "AC EVO Trainer", then "AC EVO Paddock" (until 0.13), and is now **Curb & Apex**. These identifiers stay, so installed HUDs, old exports, backups and paired tablets keep working:
`trainerhud` (mod folder/ID), the `[TrainerHUD-cmd|launch|cat]` log tags, the `ace-trainerhud` CSS class, `window.trainerOverlay`, `__trainerRelaunch`, `TRAINER_SUPERVISED`, the `acevo-trainer-lap` export format, `ACEVO_DATA`, every lowercase `paddock` ID (appId `local.acevo.paddock`, the `acevo-paddock-backup` format, `paddockdash`, `paddock_start`, `PADDOCK_*`), the `Paddock-dash.apk` asset and the live `acevo-paddock-leaderboard` Worker and database.
User-facing text says "Curb & Apex" / "Curb & Apex HUD". File, folder and process names say "Curb and Apex" (`&` breaks Windows scripts; in Electron menu labels write `&&`). Never create a GitHub repo called `AC-EVO-Paddock`: that would break the redirects old installs rely on.

## Release checklist

Ask the user before pushing, tagging or publishing. Each of those is public.

1. **Version:** bump `version` in `package.json` and in both top-level entries of `package-lock.json` (semver; betas are `0.x.y-beta.N`). If the in-game HUD changed, also bump `mod/trainerhud/app.json` `version`.
   If AC EVO updated since the last release, check that `mod/ACEUIAppLoader/loader.json` `game` matches the new game version. If it doesn't, replace both zips with the matching [ACE UI App Loader release](https://github.com/dreasgrech/ACEUIAppLoader/releases) and update `version`, `game` and the two `.kspkg` SHA-256s. Curb & Apex never installs a loader that was built for a different game version.
2. **Syntax check and tests:** `npm run check` (syntax of every shipped script) and `npm test` (unit tests + API smoke test against a mock server, ~2 s). Both must pass. The tests use temporary data dirs under `%TEMP%\paddock-tests` and never write to `data\` or `Saved Games\ACE`.
3. **Secret scan of what will be committed:**
   - `git diff --cached --name-only | grep -iE "^data/|node_modules|^dist/|\.db$|settings\.json|\.log$"` must print nothing.
   - `git grep --cached -nIE "AIza[0-9A-Za-z_-]{20,}|AQ\.[A-Za-z0-9_-]{20,}|ghp_|gho_|sk-[A-Za-z0-9]{20,}"` must print nothing.
4. **Commit** (end with the Co-Authored-By line from the session's attribution instructions) and push `main`.
5. **Build:** `rm -rf dist && npx electron-builder --win dir`, which gives `dist/win-unpacked/Curb and Apex.exe`. Use the build only, not `npm run dist`, which also deploys locally.
6. **Smoke test** with a throwaway data dir, so nothing is written into the build:
   - Easiest: `npm run smoke:packaged`, which does all of this with scratch `ACEVO_DATA` and `ACE_DIR`. When port 8080 is busy it prints `SKIPPED (NOT TESTED)` and tests nothing, so quit the app first and check that the output did not say it skipped.
   - By hand in PowerShell: `Remove-Item Env:ELECTRON_RUN_AS_NODE`; set `$env:ACEVO_DATA` to a scratch folder **and** `$env:ACE_DIR` to a scratch folder (e.g. `<scratch>\ACE`; the app installs the loader and HUD there at start, so without it the run writes into the real `Saved Games\ACE`); start the exe; `Invoke-WebRequest http://127.0.0.1:8080/ -UseBasicParsing` should give 200 (not `localhost`: Windows PowerShell tries IPv6 first and can time out, while the server listens on 127.0.0.1 only) with title "Curb & Apex"; check `<scratch>\logs\paddock.log`; then `Stop-Process -Name "Curb & Apex"`.
   - Port 8080 must be free, so quit the user's running app first.
   - The Claude session has `ELECTRON_RUN_AS_NODE=1` set, so it must be cleared or Electron runs as plain Node.
   - Then confirm `dist/win-unpacked/data` does **not** exist.
7. **Zip:** copy `dist/win-unpacked` to a staging folder named `Curb and Apex`, then use PowerShell's `tar.exe -a -c -f release\Curb-and-Apex-v<ver>-win64.zip -C <stage-parent> "Curb and Apex"`.
   - Verify with .NET `System.IO.Compression.ZipFile.OpenRead`, because Git Bash's `tar` can't read zip files. There should be no `/data/`, `settings.json`, `.db` or `.apk` entries (the Android dash app is a separate release asset, so the zip that also goes to overtake.gg carries no APK).
   - grep the staged folder for the API key prefix and the driver name.
   - Get the SHA-256 with `Get-FileHash`.
8. **Tag and release:**
   ```
   git tag -a v<ver> -m "v<ver>" && git push origin v<ver>
   cp public/dash/paddock-dash.apk release/Paddock-dash.apk
   gh release create v<ver> release/Curb-and-Apex-v<ver>-win64.zip release/Paddock-dash.apk -R mkulacki/curb-and-apex --prerelease --title "Curb & Apex v<ver>" --notes-file <notes.md>
   ```
   The APK must be on every release, named exactly `Paddock-dash.apk`: a release build's tablet dash downloads it from `releases/download/v<ver>/Paddock-dash.apk`.
   Drop `--prerelease` for a stable release. Check the asset with `gh release view v<ver> --json assets` (state should be `uploaded`).
9. **Local install (optional):** `node desktop/deploy.mjs` updates `..\Curb and Apex\`. It keeps that folder's `data\` and refuses to run while the app is open. Quit the app from the tray first.

10. **overtake.gg (optional):** the beta is also listed on overtake.gg (ACE Apps). It needs the zip uploaded there too, through "Post an update". How to do it, the browser/Cloudflare setup and form quirks are in `.claude/overtake/README.md` (gitignored, local only).

### Release notes template

Sections: what's new, Install (unzip anywhere → run `Curb and Apex.exe`; SmartScreen: *More info → Run anyway* because the build is unsigned; data lives in `data\` next to the exe; to update, replace everything except `data\`), Known limitations (Windows only; the AC EVO version it was tested on; unofficial, not affiliated with Kunos Simulazioni / 505 Games), and the SHA-256 of the zip.

## Tooling notes

- `gh` is installed at `C:\Program Files\GitHub CLI\gh.exe` and logged in as `mkulacki` (HTTPS). It may be missing from PATH in old shells; in Git Bash use `export PATH="$PATH:/c/Program Files/GitHub CLI"`.
- The build is unsigned (`no code signing certificate configured`) and has `asar: false`. Both are known and accepted for now.
- `npm start` / `start.bat` (source) and the desktop app both use port 8080, and they keep **separate** `data\` folders.
