// Renders the app icon into desktop/icon.ico + icon.png: public/dash/icon.svg (the full mark), and public/icon.svg
// (only the curb C and the line) for 40 px and smaller, where the full mark is unreadable.
// Run once after changing the logo: npm run make-icon (runs in Electron: its Chromium draws the SVGs)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow } from 'electron';

const DIR = path.dirname(fileURLToPath(import.meta.url)), PUBLIC = path.join(DIR, '..', 'public');
const uri = (f) => `data:image/svg+xml;base64,${fs.readFileSync(path.join(PUBLIC, f)).toString('base64')}`;
const SMALL = uri('icon.svg'), FULL = uri('dash/icon.svg');

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false });
  await win.loadURL('about:blank');
  const render = async (size) => Buffer.from((await win.webContents.executeJavaScript(`new Promise((ok, no) => {
    const i = new Image(${size}, ${size}); i.onerror = no;
    i.onload = () => { const c = document.createElement('canvas'); c.width = c.height = ${size}; c.getContext('2d').drawImage(i, 0, 0, ${size}, ${size}); ok(c.toDataURL('image/png')); };
    i.src = '${size <= 40 ? SMALL : FULL}'; })`)).split(',')[1], 'base64');
  const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256], pngs = [];
  for (const n of sizes) pngs.push(await render(n));
  // ICO with embedded PNGs (supported since Windows Vista)
  const head = Buffer.alloc(6 + 16 * sizes.length);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
  let offset = head.length;
  sizes.forEach((n, i) => {
    const e = 6 + 16 * i;
    head[e] = n >= 256 ? 0 : n; head[e + 1] = n >= 256 ? 0 : n;
    head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(pngs[i].length, e + 8); head.writeUInt32LE(offset, e + 12);
    offset += pngs[i].length;
  });
  fs.writeFileSync(path.join(DIR, 'icon.ico'), Buffer.concat([head, ...pngs]));
  fs.writeFileSync(path.join(DIR, 'icon.png'), pngs[sizes.indexOf(256)]);
  console.log('wrote desktop/icon.ico and desktop/icon.png');
  app.quit();
}).catch((e) => { console.error(e); app.exit(1); });
