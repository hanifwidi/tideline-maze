// TIDELINE v4 capture (13 Dec, Astra-directed): four frames from real
// runs played through the game's own tryMove and T/C key handlers in
// headless Chrome. Routes are fixed move strings (gameplay data); the
// driver waits in real active time for tide phases and asserts the
// exact run invariants before each capture.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';

const repoRoot = new URL('../', import.meta.url).pathname;
const gameRoot = join(repoRoot, 'game');
const shotsDir = join(repoRoot, 'screenshots');
const statsPath = join(repoRoot, '..', 'hidden_files', 'shot-stats-v4.json');
const PORT = 8802;
const CDP_PORT = 9342;
const MAX_SHOT_BYTES = 240 * 1024;

const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };
const server = createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://localhost');
  const rel = normalize(decodeURIComponent(url.pathname)).replace(/^[/.]+/, '');
  const full = join(gameRoot, rel === '' ? 'index.html' : rel);
  try {
    if (!statSync(full).isFile()) throw new Error('nf');
    res.writeHead(200, { 'content-type': TYPES[extname(full)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(readFileSync(full));
  } catch { res.writeHead(404); res.end('not found'); }
});
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));

const chrome = spawn(process.env.CHROME_BIN ||
  '/home/hatch/.cache/puppeteer/chrome/linux-158.0.8127.88/chrome-linux64/chrome', [
  '--headless=new', '--disable-gpu', '--no-sandbox',
  '--remote-debugging-port=' + CDP_PORT, '--window-size=1280,800',
  '--autoplay-policy=no-user-gesture-required', '--hide-scrollbars', 'about:blank',
], { stdio: ['ignore', 'pipe', 'pipe'] });

async function waitJson(path, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch('http://127.0.0.1:' + CDP_PORT + path);
      if (res.ok) return await res.json();
    } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error('CDP endpoint not ready: ' + path);
}
const version = await waitJson('/json/version');
const ws = new WebSocket(version.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let nextId = 1;
const pending = new Map();
ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(JSON.stringify(msg.error))); else resolve(msg.result);
  }
});
function send(method, params = {}, sessionId) {
  const id = nextId++;
  const payload = { id, method, params };
  if (sessionId) payload.sessionId = sessionId;
  return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); ws.send(JSON.stringify(payload)); });
}
const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
await send('Page.enable', {}, sessionId);
await send('Runtime.enable', {}, sessionId);
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false }, sessionId);

async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId);
  if (result.exceptionDetails) throw new Error('evaluate failed: ' + JSON.stringify(result.exceptionDetails).slice(0, 600));
  return result.result ? result.result.value : undefined;
}
function jpegSize(buf) {
  let i = 2;
  while (i < buf.length - 9) {
    if (buf[i] !== 0xff) { i++; continue; }
    const marker = buf[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    i += 2 + buf.readUInt16BE(i + 2);
  }
  return null;
}
async function capture(fileName) {
  const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 88, captureBeyondViewport: false }, sessionId);
  const bytes = Buffer.from(data, 'base64');
  const size = jpegSize(bytes);
  if (!size || size.width !== 1280 || size.height !== 800) throw new Error(fileName + ': expected 1280x800, got ' + JSON.stringify(size));
  if (bytes.length >= MAX_SHOT_BYTES) throw new Error(fileName + ': ' + bytes.length + ' bytes exceeds 240 KiB cap');
  writeFileSync(join(shotsDir, fileName), bytes);
  console.log('SHOT ' + fileName + ' ' + bytes.length + ' bytes');
  return bytes.length;
}

// In-page replay: fixed routes, real active-time tide waits, exact
// snapshot assertions (steps / unique cells / ink / CHARTED).
const REPLAY = `
(async function (which) {
  var TL = window.TL, api = window.__TIDELINE__;
  var mazeGen = TL.mazeGenerator, tides = TL.tideGates, ink = TL.inkChart, tools = TL.tools;
  var dirs = { U: [0, -1], D: [0, 1], L: [-1, 0], R: [1, 0] };
  function get() { return api.getState(); }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function key(k) { document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); }
  function check(cond, msg) { if (!cond) throw new Error('REPLAY ' + which + ': ' + msg); }
  function validate() {
    var s = get();
    check(ink.validateChartInvariants(s.chart, s.maze.startIndex), 'chart invariants');
    check(ink.visitedCount(s.chart) <= s.chart.steps + 1, 'visited<=steps+1');
    check(s.chart.inkLeft === s.chart.initialInk - s.chart.steps, 'ink=budget-steps');
  }
  async function settle() {
    var start = performance.now();
    for (;;) {
      var s = get(), x = s.playerIndex % s.maze.cols, y = Math.floor(s.playerIndex / s.maze.cols);
      if (s.px === x && s.py === y) return;
      check(performance.now() - start < 4000, 'movement did not settle');
      await sleep(16);
    }
  }
  async function walk(route) {
    for (var i = 0; i < route.length; i++) {
      await settle();
      var d = dirs[route[i]];
      check(api.tryMove(d[0], d[1]), 'move ' + i + ' ' + route[i] + ' rejected at cell ' + get().playerIndex);
      await sleep(150);
    }
    await settle();
  }
  async function waitPhase(targetMs) {
    var start = Date.now();
    while (Date.now() - start < 60000) {
      var phase = get().activeTimeMs % 24000;
      var diff = (targetMs - phase + 24000) % 24000;
      if (diff < 120 || diff > 23880) return;
      await sleep(Math.min(diff, 400));
    }
    throw new Error('tide phase wait timed out');
  }
  function gateBetween(a, b) {
    var s = get();
    for (var i = 0; i < s.maze.gates.length; i++) {
      var g = s.maze.gates[i];
      if ((g.a === a && g.b === b) || (g.a === b && g.b === a)) return g;
    }
    throw new Error('gate ' + a + '-' + b + ' not found');
  }
  function routeNow(extraId) {
    var s = get(), ids = {};
    for (var i = 0; i < s.maze.gates.length; i++) {
      if (tides.getGateState(s.maze.gates[i], s.activeTimeMs).passable) ids[s.maze.gates[i].id] = true;
    }
    if (extraId !== null) ids[extraId] = true;
    return mazeGen.bfsRouteDistances(s.maze, s.playerIndex, ids)[s.maze.exitIndex];
  }
  function bump(dir) {
    var s = get(), steps = s.chart.steps, cell = s.playerIndex, d = dirs[dir];
    check(!api.tryMove(d[0], d[1]) && get().chart.steps === steps && get().playerIndex === cell, 'shut gate bump moved/charged');
  }
  function confirm(steps, unique, left, pct) {
    var c = get().chart; validate();
    check(c.steps === steps && ink.visitedCount(c) === unique && c.inkLeft === left && ink.chartedPercent(c) === pct,
      'snapshot steps=' + c.steps + ' unique=' + ink.visitedCount(c) + ' ink=' + c.inkLeft + ' pct=' + ink.chartedPercent(c));
  }
  if (which === 'cover') {
    api.resetRun(1, 11556901);
    await walk('URRRDRURRRDRRRRUUUULLULLDLLULDLDRRRRDLLLLLLLUUURDDRUURULLLUURRRULLLURRRURURDDLDDRDLDRRRUUULUURRDDRDDRUURRULLULURRDRURRDLDDDLLDRDRU');
    confirm(130, 131, 58, 55);
    await waitPhase(4500);
    var g = gateBetween(103, 104);
    check(get().playerIndex === 103, 'cover bank cell');
    check(routeNow(null) === 59 && routeNow(g.id) === 11, 'route 59->11 got ' + routeNow(null) + '->' + routeNow(g.id));
    bump('R'); key('t');
    check(g.bridged && get().stock.rope === 1, 'bridge built');
    await walk('R');
    confirm(131, 132, 57, 56);
  } else if (which === 'finish') {
    check(get().seed === 11556901 && get().playerIndex === 104 && get().chart.steps === 131, 'finish continues cover run');
    await walk('UURUUURDRU');
    await sleep(2100);
    confirm(141, 142, 47, 60);
    var s = get();
    check(s.screen === 'finished' && s.result && s.result.score === 1552 && s.result.stars === 3,
      'finish score/stars: ' + (s.result ? s.result.score + '/' + s.result.stars : 'none'));
  } else if (which === 'decision') {
    api.resetRun(0, 584);
    await walk('RRRURDRRRRRUUULUULURULULLLLDLULLDRDDRRRDRURDRDDRL');
    await waitPhase(3000);
    var dg = gateBetween(79, 91);
    check(get().playerIndex === 79, 'decision bank cell');
    check(routeNow(null) === 32 && routeNow(dg.id) === 18, 'route 32->18 got ' + routeNow(null) + '->' + routeNow(dg.id));
    bump('D');
    confirm(49, 49, 26, 45);
    check(get().chart.inked[80] && get().maze.deadEnds.indexOf(80) >= 0, 'dead-end X present');
  } else if (which === 'chalk') {
    api.resetRun(2, 623);
    await walk('URDRUUURDRDDRURDRUUURRDDDRRUUURURURULLURULLDDDDLUUULULDDDDLUULDLUULULURRULUULUURRRULLLURRRRRDDRUURRDLDDRURURURRDDLDDLULDDRRDRDRUURULURRRURRD');
    await waitPhase(15000);
    var s2 = get(), g0 = s2.maze.gates[0];
    check(s2.playerIndex === 93, 'chalk bridge bank');
    key('t'); check(g0.bridged, 'L3 bridge built');
    await walk('RDLDLDRDRDRDDLLLDRDLLULLDLDDLULURUURULLLU');
    await waitPhase(3000);
    var h = gateBetween(205, 181);
    bump('U'); key('c');
    check(tides.isGateSealed(h, get().activeTimeMs), 'L3 seal applied');
    await walk('U');
    confirm(182, 181, 47, 44);
  } else throw new Error('unknown frame ' + which);
  await sleep(120);
  var st = get();
  var gates = st.maze.gates.map(function (gg) {
    var t = tides.getGateState(gg, st.activeTimeMs);
    return gg.bridged ? 'bridge' : (t.sealed ? 'sealed' : (t.naturallyOpen ? 'open' : 'shut'));
  });
  if (which === 'cover') check(gates.join() === 'open,shut,bridge', 'cover gates ' + gates.join());
  if (which === 'chalk') check(gates.join() === 'bridge,open,shut,sealed', 'chalk gates ' + gates.join());
  return {
    which: which, level: st.levelIndex + 1, seed: st.seed, cell: st.playerIndex,
    steps: st.chart.steps, unique: ink.visitedCount(st.chart),
    chartedPercent: ink.chartedPercent(st.chart), inkLeft: st.chart.inkLeft,
    inkBudget: st.chart.initialInk, activeTimeMs: Math.round(st.activeTimeMs),
    bridgesBuilt: st.stock.bridgesBuilt, sealsUsed: st.stock.sealsUsed,
    gates: gates, routeTitle: (document.getElementById('route-title') || {}).textContent || '',
    routeMain: (document.getElementById('route-main') || {}).textContent || '',
    routeSub: (document.getElementById('route-sub') || {}).textContent || '',
    message: (document.getElementById('message-line') || {}).textContent || '',
    score: st.result ? st.result.score : null, stars: st.result ? st.result.stars : null
  };
})
`;

await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/' }, sessionId);
await new Promise((r) => setTimeout(r, 1200));

const files = { cover: '1-cover.jpg', finish: '4-finish.jpg', decision: '2-decision.jpg', chalk: '3-chalk.jpg' };
const results = {};
for (const name of ['cover', 'finish', 'decision', 'chalk']) {
  const stats = await evaluate('(' + REPLAY + ')(' + JSON.stringify(name) + ')');
  await new Promise((r) => setTimeout(r, 400));
  stats.bytes = await capture(files[name]);
  console.log(JSON.stringify(stats));
  results[name] = stats;
}
writeFileSync(statsPath, JSON.stringify(results, null, 2));
console.log('capture v4 done; stats at ' + statsPath);
ws.close(); chrome.kill('SIGTERM'); server.close(); process.exit(0);
