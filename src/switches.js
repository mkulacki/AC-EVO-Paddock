// Sidebar "Live" switches: the things a driver turns on and off between sessions, in one place. Each switch is a view
// of a setting or state that lives elsewhere (nothing is stored twice):
//   hud            in-game Curb & Apex HUD shown            settings.hudGameOff (the bridge sends {off: true} while hidden)
//   overlay        desktop overlay window               the desktop app (globalThis.__paddockOverlay); null in a browser run
//   spotter        audio brake spotter                  settings.spotter.on
//   spotterPoints  what it counts down to               settings.spotter.points: 'best' | 'mine'
//   mark           marking brake points with the button  the marker's 'button' mode (src/brakemarks.js)
//   paused         laps not saved                       recorder.state.paused (memory only: every start records again)
//   share          best laps sent to the leaderboard     settings.boardShare (needs the Steam sign-in to send anything)
//   target         the HUD's leaderboard target          settings.boardTarget: 'next' | 'p1' | 'off'
//   layout         the HUD look                         a built-in or saved HUD layout (src/hudlayouts.js); 'custom' = none matches
// The PL9 kill switch (assistOff, src/assist.js) stays above them all: while it is on, HUD and cues are off whatever
// these say. The view carries it so the sidebar can show the switches as held.
import * as settings from './settings.js';

export class SwitchError extends Error { constructor(msg, code = 400) { super(msg); this.code = code; } }

const sameLook = (a, b) => a.mode === b.mode && a.scale === b.scale && a.opacity === b.opacity
  && Object.keys({ ...a.parts, ...b.parts }).every((k) => !!a.parts[k] === !!b.parts[k]);

/**
 * deps: {assist, marker, recorder, hudLayouts, board: {status()}, overlay: () => ({isOn, set}) | null, markBound: () => bool}
 */
export function createSwitches({ assist, marker, recorder, hudLayouts, board, overlay = () => globalThis.__paddockOverlay ?? null, markBound = () => false }) {
  function layoutView() {
    const lv = hudLayouts.view(), cur = settings.hudConfig();
    const names = [...lv.presets, ...lv.list.map((l) => l.name)];
    // a saved layout that matches the whole look, else the built-in one of its mode
    const match = lv.list.find((l) => sameLook(l, cur))?.name ?? lv.presets.find((n) => settings.HUD_PRESETS[n].mode === cur.mode);
    return { current: match ?? 'custom', names };
  }

  function view() {
    const s = settings.get(), sp = settings.spotterConfig(), ov = overlay();
    let st = {};
    try { st = board.status(); } catch { /* leaderboard not reachable: shown as not signed in */ }
    return {
      assistOff: assist.isOff(),
      hud: s.hudGameOff !== true,
      overlay: ov ? !!ov.isOn() : null,
      spotter: sp.on, spotterPoints: sp.points,
      mark: marker.status()?.mode === 'button', markBound: markBound(),
      paused: !!recorder.state.paused,
      share: !!s.boardShare, signedIn: !!st.signedIn,
      target: s.boardTarget || 'next',
      layout: layoutView(),
    };
  }

  const bool = (v, name) => { if (typeof v !== 'boolean') throw new SwitchError(`${name} must be true or false`); return v; };

  /** One switch changed. -> the new view. Throws SwitchError for a bad key or value. */
  function set(key, value) {
    switch (key) {
      case 'hud': settings.update({ hudGameOff: !bool(value, key) }); break;
      case 'overlay': {
        const ov = overlay();
        if (!ov) throw new SwitchError('The desktop overlay is part of the desktop app', 409);
        ov.set(bool(value, key)); break;
      }
      case 'spotter': settings.update({ spotter: { on: bool(value, key) } }); break;
      case 'spotterPoints':
        if (!['best', 'mine'].includes(value)) throw new SwitchError('spotterPoints must be "best" or "mine"');
        settings.update({ spotter: { points: value } }); break;
      case 'mark': marker.start(bool(value, key) ? 'button' : null); break;
      case 'paused': recorder.setPaused(bool(value, key)); break;
      case 'share': settings.update({ boardShare: bool(value, key) }); break;
      case 'target':
        if (!['next', 'p1', 'off'].includes(value)) throw new SwitchError('target must be "next", "p1" or "off"');
        settings.update({ boardTarget: value }); break;
      case 'layout':
        if (typeof value !== 'string') throw new SwitchError('layout must be a layout name');
        try { hudLayouts.apply(value); } catch (e) { throw new SwitchError(e.message, e.code || 400); }
        break;
      default: throw new SwitchError(`Unknown switch ${key}`);
    }
    return view();
  }

  return { view, set };
}
