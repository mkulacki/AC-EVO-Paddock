// One setup, open for changes: its values, the AI setup engineer and saving (as the game's own .carsetup files).
// Used by the Setups tab and by the session page's Car & setup tab, where the engineer works on the session's setup
// without leaving the session (compact: no rename, notes, delete, copy or share there; those stay in Setups).
import { $, esc, api, post, askText, aiConfidence } from './util.js';
import { openTrackPicker } from './garage.js';

export const FROM = { shared: 'Shared', paddock: 'Edited in Curb & Apex', ai: 'AI engineer', copy: 'Copied' };
export const ago = (t) => { const s = (Date.now() - t) / 1000; return s < 90 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`; };

// ---------------------------------------------------------------- values as the game shows them (stored * scale)
const decimals = (x) => { const s = String(x); const i = s.indexOf('.'); return i < 0 || /e/i.test(s) ? 0 : Math.min(4, s.length - i - 1); };
const dpOf = (v) => (v.step > 0 ? decimals(+(v.step * v.scale).toFixed(6)) : 3);
const show = (v, x) => +(x * v.scale).toFixed(dpOf(v));
const snap = (v, x) => {
  let r = Number(x);
  if (!Number.isFinite(r)) return v.value;
  if (v.step > 0) r = v.min + Math.round((r - v.min) / v.step) * v.step;
  return +Math.min(v.max, Math.max(v.min, r)).toFixed(6);
};
const CORNER = { FL: 'FL', FR: 'FR', RL: 'RL', RR: 'RR', F3: 'front 3rd', R3: 'rear 3rd' };

let metaP = null; // the setup groups (src/carsetup.js GROUPS), once per page load
const groupsOf = () => (metaP ||= api('/api/setups/meta').then((m) => m.groups).catch((e) => { metaP = null; throw e; }));
let catP = null; // the game's track list, only when a track has to be picked
const tracksOf = () => (catP ||= api('/api/race').then((r) => r.catalogue.tracks).catch((e) => { catP = null; throw e; }));

// tiny Markdown: headings, bullets, bold
function md(text) {
  const inline = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`(.+?)`/g, '<code>$1</code>');
  let html = '', list = false;
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trimEnd();
    const li = line.match(/^\s*[-*] (.*)$/);
    if (li) { if (!list) { html += '<ul>'; list = true; } html += `<li>${inline(li[1])}</li>`; continue; }
    if (list) { html += '</ul>'; list = false; }
    const h = line.match(/^#{1,4} (.*)$/);
    if (h) html += `<h4 style="margin:10px 0 4px">${inline(h[1])}</h4>`;
    else if (line.trim()) html += `<p style="margin:4px 0">${inline(line)}</p>`;
  }
  return html + (list ? '</ul>' : '');
}

/**
 * Mounts the editor in `el`. Options:
 *  track()      the track the driver works on: {id, layout, name} or null (the engineer's laps; where a stock setup is saved)
 *  setTrack(t)  a track was picked here (stock setup saved, setup copied): {id, layout}
 *  session()    the session the engineer reads the car data from first (or null: the latest one)
 *  onClose      shows an "All setups" button
 *  onSaved(d, kind)  after a change on disk: kind = 'save' | 'new' | 'rename' | 'copy' | 'delete' (d null)
 *  msg(text, bad)    a message for the page
 *  compact      the session page: engineer first, a setup picker, only saving
 *  choices()    compact: [{id, name, tag}] the setups to switch between
 *  moreHref(s)  compact: link to the setup in the Setups tab
 * Returns { open(id), focusAi(), get id }.
 */
export function mountSetupEditor(el, o) {
  const ed = { setup: null, edit: null, ai: null, id: null, groups: [] };
  const msg = o.msg || (() => {});
  const track = () => o.track?.() || null;

  // ---------------------------------------------------------------- values
  const valueOf = (v) => (ed.edit && v.name in ed.edit ? ed.edit[v.name] : v.value);
  const proposal = () => (ed.ai?.result ? new Map(ed.ai.result.changes.map((c) => [c.name, c])) : new Map());
  const changedCount = () => (ed.setup?.values || []).filter((v) => Math.abs(valueOf(v) - v.value) > 1e-9).length;
  function valuesHtml(values) {
    const prop = proposal();
    const row = (v) => {
      const cur = valueOf(v), changed = Math.abs(cur - v.value) > 1e-9, p = prop.get(v.name);
      const unit = `<span class="muted unit">${esc(v.unit)}</span>`;
      let cell;
      if (v.locked) cell = `<b>${show(v, cur)}</b> ${unit} <span class="muted" style="font-size:11.5px">${v.locked === 'clicks' ? '· change in game' : '· fixed'}</span>`;
      else if (v.list) cell = `<select data-v="${esc(v.name)}">${Array.from({ length: Math.round((v.max - v.min) / (v.step || 1)) + 1 }, (_, i) => v.min + i * (v.step || 1))
        .map((x) => `<option value="${x}" ${Math.abs(x - cur) < 1e-9 ? 'selected' : ''}>Compound ${x - v.min + 1}</option>`).join('')}</select>`;
      else cell = `<input type="number" data-v="${esc(v.name)}" value="${show(v, cur)}" step="${v.step > 0 ? +(v.step * v.scale).toFixed(6) : 'any'}" min="${show(v, v.min)}" max="${show(v, v.max)}"> ${unit}`;
      return `<tr class="${changed ? 'changed' : ''} ${p ? 'diff' : ''}" title="${esc(v.tip || '')}"><td>${esc(v.label)}${v.corner ? ` <span class="muted">${CORNER[v.corner] || v.corner}</span>` : ''}</td><td>${cell}</td>
        <td class="muted range">${v.locked === 'clicks' ? '' : `${show(v, v.min)} – ${show(v, v.max)}`}${changed ? ` <span title="saved value">· was ${show(v, v.value)}</span>` : ''}</td></tr>`;
    };
    const out = [];
    for (const g of ed.groups) {
      const rows = values.filter((v) => v.group === g.id);
      if (rows.length) out.push(`<div class="setup-group"><h3>${esc(g.label)}</h3><table class="setup-values"><tbody>${rows.map(row).join('')}</tbody></table></div>`);
    }
    return `<div class="setup-values-wrap">${out.join('')}</div>`;
  }

  // ---------------------------------------------------------------- the AI setup engineer
  // the track whose laps the engineer reads: the chosen one when the setup is for it (or is a stock setup)
  const aiTrack = () => { const s = ed.setup, t = track(); return t?.id && (!s.track.id || t.id === s.track.id) ? t : null; };
  function aiHtml() {
    const a = ed.ai || {};
    const s = ed.setup;
    const res = a.result;
    const label = (name) => { const v = s.values.find((x) => x.name === name); return v ? `${v.label}${v.corner ? ` ${CORNER[v.corner] || v.corner}` : ''}` : name; };
    const val = (name, x) => { const v = s.values.find((y) => y.name === name); return v ? `${show(v, x)} ${v.unit}` : x; };
    const sess = o.session?.() && aiTrack();
    return `<div class="card plain setup-ai" ${o.compact ? '' : 'style="margin-top:16px"'}>
      <div class="row"><h2 style="margin:0">AI setup engineer</h2><span class="spacer"></span><span class="muted" style="font-size:12px">Gemini, using your laps with this car at ${esc(aiTrack()?.name || s.track.name)}${sess ? ' and the car data of this session' : ''}</span></div>
      <p class="muted" style="margin:6px 0 8px;font-size:13px">Describe what the car does (e.g. "understeer in slow corners, rear steps out on throttle at T6"). The engineer proposes a few changes to <b>${esc(s.name)}</b>; nothing is saved until you save them.</p>
      <textarea id="aiProblem" rows="3" style="width:100%" placeholder="What should be better? Leave empty for a baseline for this track.">${esc(a.problem || '')}</textarea>
      <div class="row" style="margin-top:8px"><span class="spacer"></span><button id="aiAsk" ${a.busy ? 'disabled' : ''}>${a.busy ? '<span class="spinner"></span> Thinking…' : res ? 'Ask again' : 'Ask the engineer'}</button></div>
      ${a.error ? `<p class="error">${esc(a.error)}</p>` : ''}
      ${res ? `<div class="ai-out" style="margin-top:10px">
          <div class="md">${md(res.summary)}</div>${aiConfidence(res.confidence)}
          ${res.changes.length ? `<h3 style="margin-top:12px">Proposed changes</h3><table class="setup-values"><tbody>${res.changes.map((c) => `<tr>
              <td><label class="row" style="gap:6px"><input type="checkbox" data-aipick="${esc(c.name)}" ${a.pick?.has(c.name) ? 'checked' : ''}> ${esc(label(c.name))}</label></td>
              <td style="white-space:nowrap">${esc(val(c.name, c.from))} → <b>${esc(val(c.name, c.to))}</b></td><td class="muted" style="font-size:12.5px">${esc(c.reason)}${c.confidence ? ` <span class="conf conf-${esc(c.confidence)}" style="white-space:nowrap">(confidence: ${esc(c.confidence)})</span>` : ''}</td></tr>`).join('')}</tbody></table>
            <div class="row" style="margin-top:8px"><span class="spacer"></span><button id="aiApply">Put the ticked changes in the values ▾</button></div>`
          : '<p class="muted">No setup changes proposed.</p>'}
          ${res.skipped?.length ? `<p class="muted" style="font-size:12px">Ignored (not adjustable on this car): ${esc(res.skipped.join(', '))}</p>` : ''}
          ${res.testPlan ? `<h3 style="margin-top:12px">On track</h3><div class="md">${md(res.testPlan)}</div>` : ''}
          <p class="muted" style="font-size:12px">${esc(res.model)}, ${res.usedLaps ? `${res.usedLaps} lap${res.usedLaps === 1 ? '' : 's'} used` : 'no laps recorded on this track yet'}</p>
        </div>` : ''}
    </div>`;
  }
  function bindAi() {
    const s = ed.setup;
    $('#aiProblem', el).oninput = (e) => { ed.ai = { ...(ed.ai || {}), problem: e.target.value }; };
    $('#aiAsk', el).onclick = async () => {
      ed.ai = { ...(ed.ai || {}), busy: true, error: null };
      render();
      try {
        const t = aiTrack();
        const result = await post('/api/setups/ai', { id: s.id, problem: ed.ai.problem || '', track: s.track.id || track()?.id, layout: t?.layout || null, session: (t && o.session?.()) || null });
        if (ed.setup?.id !== s.id) return;
        ed.ai = { ...ed.ai, busy: false, result, pick: new Set(result.changes.map((c) => c.name)) };
      } catch (e) { ed.ai = { ...ed.ai, busy: false, error: e.message }; }
      if (ed.setup?.id === s.id) render();
    };
    el.querySelectorAll('[data-aipick]').forEach((b) => { b.onchange = () => { if (b.checked) ed.ai.pick.add(b.dataset.aipick); else ed.ai.pick.delete(b.dataset.aipick); }; });
    $('#aiApply', el)?.addEventListener('click', () => {
      ed.edit = { ...(ed.edit || {}) };
      for (const c of ed.ai.result.changes) if (ed.ai.pick.has(c.name)) ed.edit[c.name] = c.to;
      render();
      $('.setup-values-wrap', el)?.closest('.card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  // ---------------------------------------------------------------- the setup card
  const valuesHead = (n) => `<div class="row" style="margin-top:16px"><h2 style="margin:0">Values</h2><span class="spacer"></span><span class="muted" style="font-size:12.5px">${n ? `${n} changed, not saved yet` : 'change any value, then save'}</span></div>
    ${ed.setup.values ? valuesHtml(ed.setup.values) : `<p class="error">${esc(ed.setup.error || 'The values could not be read.')}</p>`}`;
  const saveBar = (s, n) => `<button class="ghost" id="eReset" ${n ? '' : 'disabled'}>Undo changes</button>
    ${s.builtin ? '' : `<button id="eOver" ${n ? '' : 'disabled'} title="replace this setup's values">Save</button>`}
    <button class="primary" id="eNew" ${n ? '' : 'disabled'}>Save as new setup…</button>`;
  function detailHtml() {
    const s = ed.setup, n = changedCount();
    if (o.compact) return compactHtml(s, n);
    if (s.builtin) return builtinHtml(s, n);
    return `<div class="card plain setup-detail">
      <div class="row">${o.onClose ? '<button class="small ghost" data-close>All setups</button>' : ''}<span class="spacer"></span>
        ${s.from && FROM[s.from] ? `<span class="badge">${esc(FROM[s.from])}</span>` : ''}<span class="muted" style="font-size:12px">saved ${esc(ago(s.updatedAt))}</span></div>
      ${s.outdated ? `<p class="error" style="margin:10px 0 0">Saved before AC EVO ${esc(s.outdated.era)}. ${esc(s.outdated.why)}</p>` : ''}
      <div class="fields" style="margin-top:12px">
        <label>Name</label><div class="row" style="gap:8px"><input id="eName" value="${esc(s.name)}" style="flex:1"><button class="small" id="eRename">Rename</button></div>
        <label>Car and track</label><div>${esc(s.carName)} at ${esc(s.track.name)} <span class="muted" style="font-size:12px">(folder ${esc(s.carFolder)}\\${esc(s.track.folder)})</span>
          ${s.basedOn ? `<div class="muted" style="font-size:12px">made from ${esc(s.basedOn)}</div>` : ''}</div>
        <label>Notes</label><div><textarea id="eNotes" rows="3" style="width:100%" placeholder="What it is good at, what to try next…">${esc(s.notes)}</textarea></div>
      </div>
      ${valuesHead(n)}
      <div class="actionbar">
        <button class="ghost danger-ghost" id="eDel">Delete</button>
        <button class="ghost" id="eCopy" title="the game lists only the current track's setups">Copy to track…</button>
        <button class="ghost" id="eExport">Share</button>
        <span class="spacer"></span>${saveBar(s, n)}
      </div></div>
      ${s.values ? aiHtml() : ''}`;
  }
  // the game's own setup (from the car files): read-only; saved as a new file of your own for a track
  function builtinHtml(s, n) {
    const t = track();
    return `<div class="card plain setup-detail">
      <div class="row">${o.onClose ? '<button class="small ghost" data-close>All setups</button>' : ''}<span class="spacer"></span><span class="badge">stock, from the game files</span></div>
      <h2 style="margin:12px 0 4px">${esc(s.name)}</h2>
      <p class="muted" style="margin:0;font-size:13px">${esc(s.carName)}: the setup the car comes with. Change any value (or ask the AI engineer below), then save it as your own setup${t?.name ? ` for <b>${esc(t.name)}</b>` : ' for a track'}. The game lists it in its setup screen's <b>Load</b> list there.</p>
      ${valuesHead(n)}
      <div class="actionbar">
        <button class="ghost" id="eCopy" title="save it unchanged as your own setup for a track">Save unchanged to a track…</button>
        <button class="ghost" id="eExport">Share</button>
        <span class="spacer"></span>${saveBar(s, n)}
      </div></div>
      ${s.values ? aiHtml() : ''}`;
  }
  // session page: the engineer first, then the values of the chosen setup and saving
  function compactHtml(s, n) {
    const list = o.choices?.() || [];
    const t = track();
    const pick = `<label class="row" style="gap:8px">Setup <select data-pick>${list.map((c) => `<option value="${esc(c.id)}" ${c.id === s.id ? 'selected' : ''}>${esc(c.name)}${c.tag ? ` (${esc(c.tag)})` : ''}</option>`).join('')}
      ${list.some((c) => c.id === s.id) ? '' : `<option value="${esc(s.id)}" selected>${esc(s.name)}</option>`}</select></label>`;
    return `${s.values ? aiHtml() : ''}
      <div class="card plain setup-detail" style="margin-top:16px">
      <div class="row">${pick}<span class="spacer"></span>${s.builtin ? '<span class="badge">stock, from the game files</span>' : s.from && FROM[s.from] ? `<span class="badge">${esc(FROM[s.from])}</span>` : ''}
        ${o.moreHref ? `<a href="${esc(o.moreHref(s))}" title="Rename, notes, copy to another track, share or delete">Open in Setups ›</a>` : ''}</div>
      ${s.outdated ? `<p class="error" style="margin:10px 0 0">Saved before AC EVO ${esc(s.outdated.era)}. ${esc(s.outdated.why)}</p>` : ''}
      ${s.builtin ? `<p class="muted" style="margin:8px 0 0;font-size:13px">The setup the car comes with. Saved as a new setup${t?.name ? ` for <b>${esc(t.name)}</b>` : ''}, it is in the game's setup screen's <b>Load</b> list there.</p>` : ''}
      ${valuesHead(n)}
      <div class="actionbar"><span class="spacer"></span>${saveBar(s, n)}</div></div>`;
  }

  // ---------------------------------------------------------------- saving
  // the track a stock setup is saved for: the chosen one, or ask
  const pickTrack = async (selected) => {
    const tracks = await tracksOf();
    return new Promise((res) => openTrackPicker({ tracks, selected, onPick: (t) => res({ id: t.id, layout: t.layout || null }) }));
  };
  const trackFor = async () => { const t = track(); if (t?.id) return t.id; const p = await pickTrack(null); o.setTrack?.(p); return p.id; };
  const aiNote = (a) => `AI engineer: ${a.problem ? `"${a.problem.trim().slice(0, 300)}". ` : ''}${a.result.changes.filter((c) => ed.edit && c.name in ed.edit).map((c) => c.name).join(', ')}`;
  async function saveValues(asName) {
    const s = ed.setup;
    try {
      const tr = s.builtin ? await trackFor() : null;
      const d = await post('/api/setups/values', { id: s.id, values: ed.edit, asName, track: tr, notes: asName && ed.ai?.result ? aiNote(ed.ai) : null, from: ed.ai?.result ? 'ai' : 'paddock' });
      ed.edit = null; ed.setup = d; ed.id = d.id;
      if (asName) ed.ai = null;
      await o.onSaved?.(d, asName ? 'new' : 'save');
      render();
      msg(asName ? `Saved as "${d.name}". In the game it is in the setup screen's Load list for ${d.track.name}.` : `"${d.name}" saved. Load it again in the game's setup screen to drive it.`);
    } catch (e) { msg(e.message, true); }
  }
  function bind() {
    const s = ed.setup;
    $('[data-close]', el)?.addEventListener('click', () => o.onClose());
    $('[data-pick]', el)?.addEventListener('change', (e) => {
      if (changedCount() && !confirm('Your changes to this setup are not saved. Switch the setup anyway?')) { e.target.value = s.id; return; }
      open(e.target.value);
    });
    if (!s.builtin && !o.compact) { // the game's own setups are read-only: no rename, notes or delete
      $('#eRename', el).onclick = async () => {
        try { ed.setup = await api(`/api/setups/file?id=${encodeURIComponent(s.id)}`, { method: 'PUT', body: JSON.stringify({ name: $('#eName', el).value }) }); ed.id = ed.setup.id; await o.onSaved?.(ed.setup, 'rename'); render(); msg('Renamed.'); } catch (e) { msg(e.message, true); }
      };
      let notesT = null;
      $('#eNotes', el).oninput = (e) => { clearTimeout(notesT); notesT = setTimeout(() => api(`/api/setups/file?id=${encodeURIComponent(s.id)}`, { method: 'PUT', body: JSON.stringify({ notes: e.target.value }) }).catch((err) => msg(err.message, true)), 600); };
      $('#eDel', el).onclick = async () => {
        if (!confirm(`Delete the setup "${s.name}"? This deletes the game's setup file.`)) return;
        try { await api(`/api/setups/file?id=${encodeURIComponent(s.id)}`, { method: 'DELETE' }); ed.setup = null; ed.id = null; ed.edit = null; ed.ai = null; await o.onSaved?.(null, 'delete'); } catch (e) { msg(e.message, true); }
      };
    }
    $('#eOver', el)?.addEventListener('click', () => { if (confirm(`Replace the values of "${s.name}"? To keep it as it is, use "Save as new setup…".`)) saveValues(null); });
    el.querySelectorAll('[data-v]').forEach((input) => {
      input.onchange = () => {
        const v = s.values.find((x) => x.name === input.dataset.v);
        const raw = input.tagName === 'SELECT' ? Number(input.value) : Number(input.value) / v.scale;
        ed.edit = { ...(ed.edit || {}), [v.name]: snap(v, raw) };
        if (Math.abs(ed.edit[v.name] - v.value) < 1e-9) delete ed.edit[v.name];
        const keep = window.scrollY; render(); window.scrollTo(0, keep);
      };
    });
    $('#eReset', el).onclick = () => { ed.edit = null; render(); };
    $('#eNew', el).onclick = async () => {
      const name = await askText('Name of the new setup', ed.ai?.result?.name || `${s.name} v2`);
      if (name) saveValues(name);
    };
    $('#eExport', el)?.addEventListener('click', () => { location.href = `/api/setups/export?id=${encodeURIComponent(s.id)}`; });
    $('#eCopy', el)?.addEventListener('click', async () => {
      try {
        const t = await pickTrack(track());
        const d = await post('/api/setups/copy', { id: s.id, track: t.id });
        o.setTrack?.(t); ed.setup = d; ed.id = d.id; ed.edit = null;
        await o.onSaved?.(d, 'copy'); render();
        msg(`${s.builtin ? 'Saved' : 'Copied'} as "${d.name}" for ${d.track.name}. In the game it is in the setup screen's Load list there.`);
      } catch (e) { msg(e.message, true); }
    });
    if (s.values) bindAi();
  }

  function render() {
    if (!ed.setup || !el.isConnected) return;
    el.innerHTML = detailHtml();
    bind();
  }
  async function open(id) {
    if (ed.id !== id) { ed.edit = null; ed.ai = null; }
    ed.id = id;
    try {
      const [groups, d] = await Promise.all([groupsOf(), api(`/api/setups/file?id=${encodeURIComponent(id)}`)]);
      if (ed.id !== id) return false;
      ed.groups = groups; ed.setup = d;
    } catch (e) { msg(e.message, true); if (ed.id === id) { ed.setup = null; ed.id = null; } return false; }
    render();
    return true;
  }
  function focusAi() {
    const box = $('#aiProblem', el);
    if (!box) return;
    box.closest('.card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    box.focus({ preventScroll: true });
  }
  return { open, focusAi, render, get id() { return ed.id; } };
}
