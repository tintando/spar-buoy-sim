// Drives the real page in headless Chrome over the DevTools protocol: both
// parts, both poses, a few parameters poked the way a user would, and anything
// the console complains about. Screenshots land in OUT (default out/).
//
//   node server.mjs &   node tools/browsercheck.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const URL_ = process.env.URL || 'http://localhost:8174/';
const OUT = process.env.OUT || 'out';
const PORT = 9334;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-chrome-'));
const chrome = spawn('google-chrome', [
  '--headless=new', '--disable-gpu', '--enable-unsafe-swiftshader', '--no-sandbox',
  '--no-first-run', '--disable-extensions', '--mute-audio',
  `--user-data-dir=${profile}`, `--remote-debugging-port=${PORT}`,
  '--window-size=1500,940', 'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function targets() {
  for (let i = 0; i < 60; i++) {
    try { return await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); }
    catch { await sleep(250); }
  }
  throw new Error('chrome did not come up');
}
const page = (await targets()).find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));

let msgId = 0;
const waiting = new Map();
const events = [];
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
  else if (m.method) events.push(m);
};
const send = (method, params = {}) => new Promise((res) => {
  const id = ++msgId;
  waiting.set(id, (m) => res(m.result ?? m.error));
  ws.send(JSON.stringify({ id, method, params }));
});
const evaluate = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error('page threw: ' + r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception?.description || ''));
  return r.result?.value;
};

await send('Runtime.enable');
await send('Log.enable');
await send('Page.enable');
await send('Page.navigate', { url: URL_ });
for (let i = 0; i < 100 && !(await evaluate('!!globalThis.__preview?.model').catch(() => false)); i++) await sleep(100);

fs.mkdirSync(OUT, { recursive: true });
const shoot = async (name) => {
  await sleep(350);
  const s = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(s.data, 'base64'));
};
const setSel = (id, v) => evaluate(
  `(()=>{const s=document.getElementById('${id}');s.value='${v}';s.dispatchEvent(new Event('change',{bubbles:true}));return s.value})()`);
const setParam = (key, v) => evaluate(
  `(()=>{const r=document.querySelector('#n_${key}');r.value=${v};r.dispatchEvent(new Event('change',{bubbles:true}));return document.getElementById('status').textContent})()`);
const click = (sel) => evaluate(`document.querySelector(${JSON.stringify(sel)}).click()`);
const readout = () => evaluate("[...document.querySelectorAll('#readout>*')].map(e=>e.textContent).join(' / ')");
const messages = () => evaluate("[...document.querySelectorAll('.msg')].map(e=>e.className.replace('msg ','')+': '+e.textContent).join(' | ')");

const ok = [];
await click('#reset');
for (const id of ['adapter', 'coupler']) {
  await click(`#tabs button[data-id=${id}]`);
  ok.push(`${id}: ${await evaluate("document.getElementById('status').textContent")}`);
  ok.push(`  readout: ${await readout()}`);
  ok.push(`  messages: ${await messages() || 'none'}`);
  await shoot(`${id}-section`);
  await setSel('pose', 'fitted');
  await shoot(`${id}-fitted`);
  await setSel('pose', 'print');
  await click('#section');
  await setSel('mateMode', 'off');
  await shoot(`${id}-outside`);
  await setSel('mateMode', 'see');
  await click('#section');
}

await click('#tabs button[data-id=adapter]');
for (const [k, v] of [['csStick', 3], ['csPipe', 1.5], ['squeeze', 12], ['pipeRings', 3], ['spigotLen', 14]])
  ok.push(`${k}=${v} -> ${await setParam(k, v)}`);
ok.push(`  messages: ${await messages()}`);
await shoot('adapter-pushed');
await click('#reset');
await click('#c_adTest');
ok.push(`adapter test piece: ${await evaluate("document.getElementById('status').textContent")}`);
await shoot('adapter-test');
await click('#c_adTest');
await click('#c_adPrintFitted');
ok.push(`adapter mouth down: ${await evaluate("document.getElementById('status').textContent")} · ${await readout().then((r) => r.split(' / ').slice(0, 2).join(': '))}`);
await shoot('adapter-mouth-down');
await setSel('pose', 'fitted');
ok.push(`  fitted pose turns it over: ${await evaluate("__preview.model.fitted.flip")} (want true)`);
await setSel('pose', 'print');
await click('#c_adPrintFitted');
for (const [k, v] of [['adBoreEnd', 45], ['adBoreDepth', 10]]) await setParam(k, v);
ok.push(`adapter bore, cone and 10 deep: ${await readout().then((r) => r.match(/Lightening bore \/ [^/]*/)[0])}`);
await shoot('adapter-bore-cone');
await click('#reset');
await click('#tabs button[data-id=coupler]');
ok.push(`coupler, blind bores: ${await readout()}`);
await shoot('coupler-bore');
await click('#c_cpThrough');
ok.push(`  through: ${await messages()}`);
await click('#reset');

// the mast screw tab opens as fitted, focused on the socket floor
await click('#tabs button[data-id=retainer]');
ok.push(`retainer: pose ${await evaluate("document.getElementById('pose').value")} (want fitted) · ${await evaluate("document.getElementById('status').textContent")}`);
ok.push(`  readout: ${await readout()}`);
ok.push(`  messages: ${await messages() || 'none'}`);
await shoot('retainer-section');
await click('#slideOut');
await shoot('retainer-out');
await click('#slideOut');
await setSel('cutDir', 'across');
await shoot('retainer-across');
await evaluate(`(()=>{const {camera:c,orbit:o}=__preview; const d=c.position.distanceTo(o.target); c.position.set(o.target.x+d*0.97,o.target.y,o.target.z+d*0.2); o.update()})()`);
await shoot('retainer-across-headon');
await setSel('pose', 'fitted');
await setSel('pose', 'print');
await shoot('retainer-across-printed');
await setSel('pose', 'fitted');
await setSel('cutDir', 'along');
await click('#section');
await shoot('retainer-outside');
await click('#section');
await setSel('pose', 'print');
ok.push(`  as printed, mates drawn: ${await evaluate("__preview.model.focus")} and hidden`);
await shoot('retainer-printed');
await setSel('pose', 'fitted');
for (const [k, v] of [['crArm', 6], ['crDimple', 0]]) ok.push(`${k}=${v} -> ${await setParam(k, v)}`);
ok.push(`  messages: ${await messages()}`);
await click('#reset');
await click('#tabs button[data-id=adapter]');
await setSel('pose', 'fitted');
await shoot('adapter-with-screw');
await setSel('pose', 'print');

// the foam stop opens as fitted, on the coupler, over the top disc
await click('#tabs button[data-id=foam]');
ok.push(`foam: pose ${await evaluate("document.getElementById('pose').value")} (want fitted) · ${await evaluate("document.getElementById('status').textContent")}`);
ok.push(`  readout: ${await readout()}`);
ok.push(`  messages: ${await messages() || 'none'}`);
await shoot('foam-section');
await click('#section');
await shoot('foam-outside');
await setSel('mateMode', 'off');
await setSel('pose', 'print');
await shoot('foam-printed');
await setSel('mateMode', 'see');
await click('#section');
await setSel('pose', 'fitted');
for (const [k, v] of [['fsContact', 34], ['fsAbove', 2]]) ok.push(`${k}=${v} -> ${await setParam(k, v)}`);
ok.push(`  messages: ${await messages()}`);
await click('#reset');

const bad = events.filter((e) =>
  (e.method === 'Log.entryAdded' && e.params.entry.level === 'error') || e.method === 'Runtime.exceptionThrown');
console.log(ok.join('\n'));
console.log('\nconsole errors: ' + (bad.length ? '\n' + bad.map((b) => JSON.stringify(b.params).slice(0, 400)).join('\n') : 'none'));
ws.close(); chrome.kill();
await sleep(400);
try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
process.exit(bad.length ? 1 : 0);
