// Tablet dash (#/tabletdash): switch the tablet dash on, pair a tablet with a PIN, choose the buttons, and give the
// AC EVO actions on them a keyboard key in the game's own controls (src/dash.js, src/evoinput.js, src/keys.js).
import { esc, api, post, askText } from './util.js';

const ago = (t) => { if (!t) return 'never'; const s = Math.round((Date.now() - t) / 1000); return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} days ago`; };
const PADDOCK = { ref: 'Cycle HUD reference', mark: 'Mark brake point', assist: 'HUD and cues on/off' };

export async function viewTabletDash(view, cleanup) {
  let d = await api('/api/tabletdash');
  let buttons = d.buttons.map((b) => ({ ...b })); // the list being edited (saved with Save buttons)
  let dirty = false, msg = '', msgBad = false;
  view.innerHTML = `<div class="race-head"><div><h1>Tablet dash</h1><div class="sub">A dashboard and button box on a tablet next to your rig, over your home network. The tablet opens a web page from Paddock: no app to install.</div></div></div>
    <div id="tdTop"></div><div id="tdDevices"></div><div id="tdButtons"></div><div id="tdMore"></div>`;
  const $ = (s) => view.querySelector(s);

  function say(text, bad = false) { msg = text; msgBad = bad; const el = $('#tdMsg'); if (el) { el.textContent = text; el.className = bad ? 'error' : 'muted'; } }
  async function act(body) {
    try { d = await post('/api/tabletdash', body); say(''); }
    catch (e) { say(e.message, true); }
    draw();
    return d;
  }

  // ---------------------------------------------------------------- connection
  function drawTop() {
    const urls = d.addresses.map((a) => `<div class="td-url">${esc(a.url)}</div>`).join('');
    $('#tdTop').innerHTML = `<div class="card"><div class="row"><h2 style="margin:0">Connection</h2><span class="spacer"></span>
        <label class="row"><input type="checkbox" id="tdOn" ${d.on ? 'checked' : ''}> Tablet dash on</label></div>
      ${d.on ? (d.listening
        ? `<p>On the tablet, open this address in Chrome${d.addresses.length > 1 ? ' (the one on the same network as the tablet)' : ''} and pair it with a PIN (Devices, below). On Android, the dash then offers the <b>Paddock dash app</b>: full screen, screen kept on, and it finds this PC by itself.</p>${urls || '<p class="error">This PC has no network address. Is it connected?</p>'}
           <p class="hint" style="margin-top:8px">If Windows asks whether to allow AC EVO Paddock on networks, allow it on <b>private</b> networks. In a browser, give this PC a fixed address in your router (DHCP reservation) so the tablet's bookmark keeps working; the app finds a new address by itself.</p>`
        : `<p class="error">${esc(d.error || 'Not started')}</p>`) : '<p class="muted">Off: nothing on your network can reach Paddock. Switch it on to use a tablet.</p>'}
      <div class="form" style="margin-top:12px">
        <label for="tdPort">Port</label><div class="row"><input id="tdPort" type="number" min="1024" max="65535" value="${d.port}" style="width:110px"><button class="small" id="tdPortSave">Change</button></div>
        <label>Key presses</label><label class="row"><input type="checkbox" id="tdOnly" ${d.onlyGame ? 'checked' : ''}> Only while AC EVO is the window in front</label>
        <div class="hint">Recommended. Off: a tablet button also types into whatever window is in front (a chat, a browser).</div>
      </div></div>`;
    $('#tdOn').onchange = (e) => act({ action: 'on', on: e.target.checked });
    $('#tdPortSave').onclick = () => act({ action: 'port', port: Number($('#tdPort').value) });
    $('#tdOnly').onchange = (e) => act({ action: 'onlyGame', on: e.target.checked });
  }

  // ---------------------------------------------------------------- devices and pairing
  function drawDevices() {
    const p = d.pairing;
    const left = p ? Math.max(0, Math.round((p.expiresAt - Date.now()) / 1000)) : 0;
    $('#tdDevices').innerHTML = `<div class="card"><div class="row"><h2 style="margin:0">Devices</h2><span class="spacer"></span>
        ${p ? '<button class="small ghost" id="tdCancel">Cancel</button>' : `<button class="go" id="tdPair" ${d.listening ? '' : 'disabled title="Switch the tablet dash on first"'}>Pair a device</button>`}</div>
      ${p ? `<div class="td-pin"><div class="muted">Enter this PIN on the tablet</div><div class="td-pin-num">${esc(p.pin)}</div><div class="muted">Valid for ${left} s · ${p.triesLeft} ${p.triesLeft === 1 ? 'try' : 'tries'}</div></div>` : ''}
      ${d.devices.length ? `<table class="td-dev"><thead><tr><th>Name</th><th>Screen</th><th>Seen</th><th></th></tr></thead><tbody>${d.devices.map((x) => `<tr>
          <td>${x.online ? '<span class="td-dot on" title="Connected"></span>' : '<span class="td-dot" title="Not connected"></span>'} ${esc(x.name)}${x.app ? ' <span class="muted">· app</span>' : ''}</td>
          <td class="muted">${x.screen?.w ? `${x.screen.w} × ${x.screen.h}${x.screen.dpr ? ` @${x.screen.dpr}x` : ''}` : '–'}</td>
          <td class="muted">${x.online ? 'connected' : ago(x.lastSeen)}</td>
          <td style="text-align:right"><button class="small ghost" data-rename="${esc(x.id)}">Rename</button> <button class="small ghost danger-ghost" data-revoke="${esc(x.id)}">Remove</button></td></tr>`).join('')}</tbody></table>`
        : '<p class="muted">No tablet paired yet. Press Pair a device, open the address above on the tablet and enter the PIN.</p>'}
      </div>`;
    $('#tdPair')?.addEventListener('click', () => act({ action: 'pair' }));
    $('#tdCancel')?.addEventListener('click', () => act({ action: 'cancelPair' }));
    view.querySelectorAll('[data-revoke]').forEach((b) => { b.onclick = () => { if (confirm('Remove this device? It needs a new PIN to connect again.')) act({ action: 'revoke', id: b.dataset.revoke }); }; });
    view.querySelectorAll('[data-rename]').forEach((b) => { b.onclick = async () => { const n = await askText('Name of this device', d.devices.find((x) => x.id === b.dataset.rename)?.name); if (n) act({ action: 'rename', id: b.dataset.rename, name: n }); }; });
  }

  // ---------------------------------------------------------------- buttons
  const actions = () => d.evo.actions || [];
  const groups = () => [...new Set(actions().map((a) => a.group))];
  function actionSelect(b, i) {
    const val = b.kind === 'game' ? `game:${b.action}` : b.kind === 'paddock' ? `paddock:${b.paddock}` : 'key';
    const opts = groups().map((g) => `<optgroup label="AC EVO: ${esc(g)}">${actions().filter((a) => a.group === g).map((a) => `<option value="game:${a.key}" ${val === `game:${a.key}` ? 'selected' : ''}>${esc(a.label)}</option>`).join('')}</optgroup>`).join('');
    return `<select data-i="${i}" data-f="what">${opts}<optgroup label="Paddock">${Object.entries(PADDOCK).map(([k, l]) => `<option value="paddock:${k}" ${val === `paddock:${k}` ? 'selected' : ''}>${esc(l)}</option>`).join('')}</optgroup>
      <optgroup label="Other"><option value="key" ${val === 'key' ? 'selected' : ''}>A key of my choice…</option></optgroup></select>`;
  }
  function keyCell(b) {
    if (b.kind === 'paddock') return '<span class="muted">Paddock</span>';
    if (b.kind === 'key') return `<input data-f="key" value="${esc(b.key || '')}" placeholder="e.g. F9 or Ctrl+P" style="width:130px">`;
    const a = actions().find((x) => x.key === b.action);
    const k = a?.keyNow;
    const clash = k && d.evo.conflicts.find((c) => c.key === k);
    return k ? `<kbd>${esc(k)}</kbd>${clash ? ` <span class="td-warn" title="${esc(`In AC EVO, ${k} also does: ${clash.labels.filter((l) => l !== a.label).join(', ')}`)}">also does ${esc(clash.labels.filter((l) => l !== a.label).join(', '))}</span>` : ''}` : '<span class="td-warn">no key yet</span>';
  }
  function drawButtons() {
    const missing = buttons.filter((b) => b.kind === 'game' && !actions().find((a) => a.key === b.action)?.keyNow);
    const evo = d.evo;
    $('#tdButtons').innerHTML = `<div class="card"><div class="row"><h2 style="margin:0">Buttons</h2><span class="muted">· the tablet's Buttons screen, in this order</span><span class="spacer"></span>
        <button class="small ghost" id="tdDefaults">Start from the default set</button><button class="small" id="tdAdd">Add a button</button></div>
      <p class="hint" style="margin:4px 0 10px">An AC EVO button presses whatever key the game has for that control, so it keeps working if you change the key in the game. Hold: the key stays down while your finger is on the button (starter, horn, look back).</p>
      ${evo.error ? `<p class="error">${esc(evo.error)}</p>` : ''}
      <table class="td-btns"><thead><tr><th>Label on the tablet</th><th>Does</th><th>Key in AC EVO</th><th>Press</th><th></th></tr></thead><tbody>
      ${buttons.map((b, i) => `<tr data-row="${i}">
        <td><input data-f="label" value="${esc(b.label)}" maxlength="24"></td>
        <td>${actionSelect(b, i)}</td>
        <td>${keyCell(b)}</td>
        <td>${b.kind === 'paddock' ? '' : `<select data-f="mode"><option value="tap" ${b.mode !== 'hold' ? 'selected' : ''}>Tap</option><option value="hold" ${b.mode === 'hold' ? 'selected' : ''}>Hold</option></select>`}</td>
        <td style="white-space:nowrap;text-align:right"><button class="small ghost" data-up="${i}" ${i ? '' : 'disabled'} aria-label="Move up">↑</button><button class="small ghost" data-down="${i}" ${i < buttons.length - 1 ? '' : 'disabled'} aria-label="Move down">↓</button><button class="small ghost danger-ghost" data-del="${i}" aria-label="Remove">✕</button></td>
      </tr>`).join('')}</tbody></table>
      <div class="row" style="margin-top:12px"><button class="${dirty ? 'primary' : ''}" id="tdSave" ${dirty ? '' : 'disabled'}>Save buttons</button><span id="tdMsg" class="${msgBad ? 'error' : 'muted'}" role="status">${esc(msg)}</span></div>
      <div class="td-evo">
        <div><b>${missing.length ? `${missing.length} button${missing.length === 1 ? ' has' : 's have'} no key in AC EVO yet.` : 'Every AC EVO button has a key in the game.'}</b>
          <div class="muted">Set up in AC EVO gives each of them a key nothing else uses (F13–F24 first) and writes it into the game's keyboard controls. Your own bindings are never changed. A copy of the controls file is kept first.</div>
          ${evo.gameRunning ? '<div class="td-warn">Close AC EVO first: the game writes its controls back when it closes.</div>' : ''}
          ${evo.conflicts?.length ? `<div class="td-warn" style="margin-top:6px">In AC EVO, ${evo.conflicts.map((c) => `<kbd>${esc(c.key)}</kbd> does ${esc(c.labels.join(' and '))}`).join('; ')}. One press does both. Change one of them in the game's Controls if that is not what you want.</div>` : ''}</div>
        <button class="go" id="tdBind" ${missing.length && evo.canWrite && !dirty ? '' : 'disabled'} title="${dirty ? 'Save the buttons first' : ''}">Set up in AC EVO</button>
      </div></div>`;
    const row = (el) => buttons[Number(el.closest('[data-row]').dataset.row)];
    const changed = () => { dirty = true; drawButtons(); };
    view.querySelectorAll('#tdButtons [data-f]').forEach((el) => {
      el.onchange = () => {
        const b = row(el), f = el.dataset.f;
        if (f === 'label') b.label = el.value;
        else if (f === 'mode') b.mode = el.value;
        else if (f === 'key') b.key = el.value;
        else if (f === 'what') {
          const v = el.value;
          const auto = !b.label || b.label === b.autoLabel;
          if (v.startsWith('game:')) { const a = actions().find((x) => x.key === v.slice(5)); Object.assign(b, { kind: 'game', action: v.slice(5), mode: a?.mode || 'tap' }); if (auto) b.label = b.autoLabel = a?.label || 'Button'; }
          else if (v.startsWith('paddock:')) { Object.assign(b, { kind: 'paddock', paddock: v.slice(8), mode: 'tap' }); if (auto) b.label = b.autoLabel = PADDOCK[v.slice(8)]; }
          else Object.assign(b, { kind: 'key', key: b.key || '' });
        }
        changed();
      };
    });
    view.querySelectorAll('[data-up]').forEach((x) => { x.onclick = () => { const i = +x.dataset.up; [buttons[i - 1], buttons[i]] = [buttons[i], buttons[i - 1]]; changed(); }; });
    view.querySelectorAll('[data-down]').forEach((x) => { x.onclick = () => { const i = +x.dataset.down; [buttons[i + 1], buttons[i]] = [buttons[i], buttons[i + 1]]; changed(); }; });
    view.querySelectorAll('[data-del]').forEach((x) => { x.onclick = () => { buttons.splice(+x.dataset.del, 1); changed(); }; });
    $('#tdAdd').onclick = () => {
      const a = actions().find((x) => !buttons.some((b) => b.action === x.key)) || actions()[0];
      buttons.push(a ? { id: `b${Date.now().toString(36)}`, kind: 'game', action: a.key, label: a.label, autoLabel: a.label, mode: a.mode } : { id: `b${Date.now().toString(36)}`, kind: 'key', key: '', label: 'Button', mode: 'tap' });
      changed();
    };
    $('#tdDefaults').onclick = async () => {
      if (!confirm('Replace your buttons with the default set (pit limiter, TC, ABS, brake bias, engine map, lights…)?')) return;
      dirty = false;
      await act({ action: 'defaults' });
    };
    $('#tdSave').onclick = async () => {
      const r = await act({ action: 'buttons', buttons: buttons.map(({ autoLabel, ...b }) => b) });
      if (!msgBad) { buttons = r.buttons.map((b) => ({ ...b, action: b.action })); dirty = false; say('Saved. The tablet shows them at once.'); drawButtons(); }
    };
    $('#tdBind').onclick = async () => {
      const r = await act({ action: 'bind' });
      if (r?.bound) say(r.bound.added.length ? `Set up in AC EVO: ${r.bound.added.map((x) => `${x.label} = ${x.spec}`).join(', ')}.` : 'Nothing to set up: every button has a key.');
    };
  }

  // ---------------------------------------------------------------- wheel button, key test
  function drawMore() {
    const sb = d.screenButton;
    $('#tdMore').innerHTML = `<div class="card"><h2>More</h2><div class="form">
        <label>Next screen on the tablet</label><div class="row"><span>${sb ? `${esc(sb.name || 'Wheel')}, button ${sb.button}` : '<span class="muted">No wheel button</span>'}</span>
          <button class="small" id="tdSb">${sb ? 'Change' : 'Set a wheel button'}</button>${sb ? '<button class="small ghost" id="tdSbClear">Clear</button>' : ''}<span id="tdSbMsg" class="muted"></span></div>
        <div class="hint">A button on your wheel or button box flips the tablet to its next screen (Drive → Buttons → Paddock).</div>
        <label for="tdTestKey">Check key presses</label><div class="row"><input id="tdTestKey" value="${esc(d.evo.actions?.find((a) => a.key === '520:0')?.keyNow || 'F13')}" style="width:130px"><button class="small" id="tdTest">Send in 5 seconds</button><span id="tdTestMsg" class="muted"></span></div>
        <div class="hint">One-time check that AC EVO accepts Paddock's key presses: press Send, click into the game within 5 seconds and watch (the default is your Toggle HUD key).</div>
      </div></div>`;
    $('#tdSb').onclick = async () => { $('#tdSbMsg').textContent = 'Press the wheel button now (10 s)…'; const r = await act({ action: 'screenButton' }); if (r.captured === false) say('No button press was seen.', true); };
    $('#tdSbClear')?.addEventListener('click', () => act({ action: 'screenButton', clear: true }));
    $('#tdTest').onclick = async () => {
      const m = $('#tdTestMsg');
      let n = 5; m.textContent = `Click into AC EVO… ${n}`;
      const t = setInterval(() => { n--; if (n > 0) m.textContent = `Click into AC EVO… ${n}`; }, 1000);
      try {
        const r = await post('/api/tabletdash', { action: 'testKey', key: $('#tdTestKey').value });
        m.textContent = r.test.ok ? `Sent ${r.test.key}. Did the game react?` : r.test.error;
        m.className = r.test.ok ? 'muted' : 'error';
      } catch (e) { m.textContent = e.message; m.className = 'error'; }
      clearInterval(t);
    };
  }

  function draw() {
    drawTop(); drawDevices(); drawMore();
    if (!dirty) buttons = d.buttons.map((b) => ({ ...b }));
    drawButtons();
  }
  draw();
  // while a PIN is shown, and to keep the device list current
  const poll = setInterval(async () => {
    if (!view.isConnected) return;
    try {
      const was = d.pairing;
      const next = await api('/api/tabletdash');
      const paired = was && !next.pairing && next.devices.length > d.devices.length;
      d = next;
      drawDevices(); drawTop();
      if (paired) say(`Paired "${d.devices[d.devices.length - 1].name}".`);
    } catch { /* next time */ }
  }, 1500);
  cleanup.push(() => clearInterval(poll));
}
