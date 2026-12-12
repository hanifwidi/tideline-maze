// TIDELINE v2.1 screenshot capture: one real Level 2 seed 1207 run,
// planned for an honest three-star finish, played through the game's
// own tryMove and keyboard tool handlers in headless Chrome.
//
// Route (BFS-planned, stable edges = land + bridged/sealed canals):
//   start -> 182 (chalk-seal gate 0) -> cross to 183 (dead end)
//   -> 93 (dead end; rope-bridge gate 2 while it is shut, gate 1 shut,
//      gate 0 sealed-open: "Bridge built - 22 steps saved.")
//   -> cross to 94 -> 88 -> detour 87 (dead end) -> back to 88
//   -> bump shut gate 1 (tide frame) -> chalk-seal gate 1 -> cross 70
//   -> lighthouse. Planned: M=57 steps, C=57 cells, score 1545.
// Nothing is inked, teleported or timed artificially: the driver only
// calls tryMove and dispatches the same T/C keys a player presses,
// and waits in real active time for tide moments. Between frames the
// driver simply stops stepping while Chrome captures; the run clock
// keeps honest active time throughout.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';

const repoRoot = new URL('../', import.meta.url).pathname;
const gameRoot = join(repoRoot, 'game');
const shotsDir = join(repoRoot, 'screenshots');
const statsPath = join(repoRoot, '..', 'hidden_files', 'shot-stats-v21.json');
const PORT = 8797;
const CDP_PORT = 9337;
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
  } catch {
    res.writeHead(404); res.end('not found');
  }
});
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));

const chrome = spawn(process.env.CHROME_BIN ||
  '/home/hatch/.cache/puppeteer/chrome/linux-158.0.8127.88/chrome-linux64/chrome', [
  '--headless=new', '--disable-gpu', '--no-sandbox',
  '--remote-debugging-port=' + CDP_PORT,
  '--window-size=1280,800',
  '--autoplay-policy=no-user-gesture-required',
  '--hide-scrollbars',
  'about:blank',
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
    if (msg.error) reject(new Error(JSON.stringify(msg.error)));
    else resolve(msg.result);
  }
});
function send(method, params = {}, sessionId) {
  const id = nextId++;
  const payload = { id, method, params };
  if (sessionId) payload.sessionId = sessionId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify(payload));
  });
}

const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
await send('Page.enable', {}, sessionId);
await send('Runtime.enable', {}, sessionId);
await send('Emulation.setDeviceMetricsOverride',
  { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false }, sessionId);

async function evaluate(expression) {
  const result = await send('Runtime.evaluate',
    { expression, returnByValue: true, awaitPromise: true }, sessionId);
  if (result.exceptionDetails) {
    throw new Error('evaluate failed: ' + JSON.stringify(result.exceptionDetails).slice(0, 600));
  }
  return result.result ? result.result.value : undefined;
}

// Minimal JPEG size reader: scan markers for a start-of-frame segment.
function jpegSize(buf) {
  let i = 2;
  while (i < buf.length - 9) {
    if (buf[i] !== 0xff) { i++; continue; }
    const marker = buf[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    const len = buf.readUInt16BE(i + 2);
    i += 2 + len;
  }
  return null;
}

async function capture(fileName) {
  const { data } = await send('Page.captureScreenshot',
    { format: 'jpeg', quality: 88, captureBeyondViewport: false }, sessionId);
  const bytes = Buffer.from(data, 'base64');
  const size = jpegSize(bytes);
  if (!size || size.width !== 1280 || size.height !== 800) {
    throw new Error(fileName + ': expected 1280x800, got ' + JSON.stringify(size));
  }
  if (bytes.length >= MAX_SHOT_BYTES) {
    throw new Error(fileName + ': ' + bytes.length + ' bytes exceeds 240 KiB cap');
  }
  writeFileSync(join(shotsDir, fileName), bytes);
  console.log('SHOT ' + fileName + ' ' + bytes.length + ' bytes ' + size.width + 'x' + size.height);
  return bytes.length;
}

// The in-page driver. Runs the whole showcase route as one continuous
// run and flags each frame when its moment arrives; the capture side
// resumes it after taking the screenshot.
const DRIVER = `
(function () {
  var TL = window.TL;
  var mazeGen = TL.mazeGenerator, tideGates = TL.tideGates;
  var inkChart = TL.inkChart, tools = TL.tools;
  var api = window.__TIDELINE__;
  var V = { frames: {}, resume: null, log: [], error: null, phase: 'init' };
  window.__V21__ = V;
  function log(msg) { V.log.push(msg); }
  function state() { return api.getState(); }
  function key(k) { document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); }
  function stableIds() {
    var st = state(), ids = {};
    for (var i = 0; i < st.maze.gates.length; i++) {
      var gate = st.maze.gates[i];
      if (gate.bridged || tideGates.isGateSealed(gate, st.activeTimeMs)) ids[gate.id] = true;
    }
    return ids;
  }
  function stepToward(target) {
    var st = state();
    var path = mazeGen.bfsRoutePath(st.maze, st.playerIndex, target, stableIds());
    if (!path) { V.error = 'no path to ' + target + ' in phase ' + V.phase; return 'error'; }
    if (path.length < 2) return 'arrived';
    var next = path[1];
    var dx = mazeGen.cellX(st.maze.cols, next) - mazeGen.cellX(st.maze.cols, st.playerIndex);
    var dy = mazeGen.cellY(st.maze.cols, next) - mazeGen.cellY(st.maze.cols, st.playerIndex);
    return api.tryMove(dx, dy) ? 'moved' : 'retry';
  }
  function snapshot(frame) {
    var st = state();
    var snap = {
      frame: frame,
      steps: st.chart.steps,
      visited: inkChart.visitedCount(st.chart),
      chartedPercent: inkChart.chartedPercent(st.chart),
      inkLeft: st.chart.inkLeft,
      inkBudget: st.chart.inkBudget,
      activeTimeMs: Math.round(st.activeTimeMs),
      playerIndex: st.playerIndex,
      rope: st.stock.rope,
      chalk: st.stock.chalk,
      bridgesBuilt: st.stock.bridgesBuilt,
      sealsUsed: st.stock.sealsUsed,
      invariantsHold: inkChart.validateChartInvariants(st.chart, st.maze.startIndex),
      visitedLeStepsPlus1: inkChart.visitedCount(st.chart) <= st.chart.steps + 1,
      inkEqualsBudgetMinusSteps: st.chart.inkLeft === st.chart.initialInk - st.chart.steps,
      chartedFormulaOk: inkChart.chartedPercent(st.chart) ===
        Math.floor((100 * inkChart.visitedCount(st.chart)) / st.chart.totalCells),
      deadEndsTouched: st.maze.deadEnds.filter(function (d) { return st.chart.inked[d] === true; }),
      message: (document.getElementById('message-line') || {}).textContent || '',
      gates: st.maze.gates.map(function (gate) {
        var gs = tideGates.getGateState(gate, st.activeTimeMs);
        return { id: gate.id, a: gate.a, b: gate.b, bridged: gate.bridged,
          sealed: gs.sealed, passable: gs.passable };
      }),
      score: st.result ? st.result.score : null,
      stars: st.result ? st.result.stars : null,
      breakdown: st.result ? inkChart.calculateScoreBreakdown(st.result) : null
    };
    V.frames[frame] = snap;
    log('ready ' + frame + ' steps=' + snap.steps + ' visited=' + snap.visited +
      ' t=' + snap.activeTimeMs + ' msg=' + snap.message);
    return snap;
  }
  api.resetRun(1, 1207);
  var gates = state().maze.gates;
  var G0 = gates[0], G1 = gates[1], G2 = gates[2];
  var stuck = 0, finishWaitStart = 0;
  V.phase = 'to-seal-bank';
  var timer = setInterval(function () {
    if (V.error) { clearInterval(timer); return; }
    var st = state();
    if (!st) return;
    if (st.screen === 'finished') {
      if (!finishWaitStart) finishWaitStart = performance.now();
      if (performance.now() - finishWaitStart > 2100) {
        clearInterval(timer);
        V.phase = 'done';
        snapshot('finish');
      }
      return;
    }
    if (st.screen !== 'playing') { V.error = 'screen ' + st.screen; return; }
    var r;
    switch (V.phase) {
      case 'to-seal-bank':
        r = stepToward(G0.a);
        if (r === 'arrived') {
          key('c');
          if (!tideGates.isGateSealed(G0, state().activeTimeMs)) { V.error = 'seal G0 failed'; return; }
          log('sealed G0 at t=' + Math.round(state().activeTimeMs));
          V.phase = 'cross-seal';
        }
        break;
      case 'cross-seal':
        r = stepToward(G0.b);
        if (r === 'arrived') V.phase = 'to-bridge-bank';
        break;
      case 'to-bridge-bank':
        r = stepToward(G2.a);
        if (r === 'arrived') { V.phase = 'bridge-wait'; log('at bridge bank t=' + Math.round(st.activeTimeMs)); }
        break;
      case 'bridge-wait': {
        var t = st.activeTimeMs;
        var saved = tools.computeBridgeStepsSaved(mazeGen, st.maze, st.playerIndex, G2, t, tideGates);
        var moment = !tideGates.isGateOpen(G2, t) && !tideGates.isGateOpen(G1, t) &&
          tideGates.isGateSealed(G0, t) && saved > 0;
        if (!moment) {
          if (t > 30000) V.error = 'bridge moment missed t=' + Math.round(t);
          break;
        }
        key('t');
        if (!G2.bridged) { V.error = 'bridge G2 failed'; return; }
        log('bridged G2 saved=' + saved + ' t=' + Math.round(t));
        snapshot('cover');
        V.phase = 'cover-resume';
        break;
      }
      case 'cover-resume':
        if (V.resume === 'cover') { V.resume = null; V.phase = 'cross-bridge'; }
        break;
      case 'cross-bridge':
        r = stepToward(G2.b);
        if (r === 'arrived') V.phase = 'to-tide-bank';
        break;
      case 'to-tide-bank':
        r = stepToward(G1.b);
        if (r === 'arrived') V.phase = 'detour-out';
        break;
      case 'detour-out':
        r = stepToward(87);
        if (r === 'arrived') V.phase = 'detour-back';
        break;
      case 'detour-back':
        r = stepToward(G1.b);
        if (r === 'arrived') V.phase = 'tide-wait';
        break;
      case 'tide-wait': {
        if (tideGates.isGateOpen(G1, st.activeTimeMs)) break;
        var dx = mazeGen.cellX(st.maze.cols, G1.a) - mazeGen.cellX(st.maze.cols, st.playerIndex);
        var dy = mazeGen.cellY(st.maze.cols, G1.a) - mazeGen.cellY(st.maze.cols, st.playerIndex);
        api.tryMove(dx, dy);
        var msg = (document.getElementById('message-line') || {}).textContent || '';
        if (msg.indexOf('Gate shut') !== 0) { V.error = 'tide bump message: ' + msg; return; }
        snapshot('tide');
        V.phase = 'tide-resume';
        break;
      }
      case 'tide-resume':
        if (V.resume === 'tide') { V.resume = null; V.phase = 'seal-exit-gate'; }
        break;
      case 'seal-exit-gate':
        key('c');
        if (!tideGates.isGateSealed(G1, state().activeTimeMs)) { V.error = 'seal G1 failed'; return; }
        log('sealed G1 at t=' + Math.round(state().activeTimeMs));
        V.phase = 'to-exit';
        break;
      case 'to-exit':
        stepToward(st.maze.exitIndex);
        break;
      default:
        V.error = 'unknown phase ' + V.phase;
    }
    if (r === 'retry') { stuck++; if (stuck > 40) V.error = 'stuck in ' + V.phase; }
    else stuck = 0;
  }, 130);
  return 'driver started';
})()
`;

await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/' }, sessionId);
await new Promise((r) => setTimeout(r, 1200));
console.log(await evaluate(DRIVER));

const results = {};
for (const frame of ['cover', 'tide', 'finish']) {
  const start = Date.now();
  let stats = null;
  while (Date.now() - start < 180000) {
    await new Promise((r) => setTimeout(r, 250));
    const err = await evaluate('window.__V21__ ? window.__V21__.error : "no driver"');
    if (err) throw new Error('driver error: ' + err);
    const value = await evaluate(
      'window.__V21__ && window.__V21__.frames.' + frame +
      ' ? JSON.stringify(window.__V21__.frames.' + frame + ') : null');
    if (value) { stats = JSON.parse(value); break; }
  }
  if (!stats) throw new Error('frame ' + frame + ' never became ready');
  // Let one render frame paint the exact moment, then capture. The
  // driver is holding position (no steps), so steps/ink/visited in
  // the pixels equal the snapshot; only the clock HUD may tick.
  await new Promise((r) => setTimeout(r, 350));
  const fileName = { cover: '1-cover.jpg', tide: '2-tide.jpg', finish: '3-finish.jpg' }[frame];
  stats.bytes = await capture(fileName);
  const live = await evaluate(
    'JSON.stringify({steps: window.__TIDELINE__.getState().chart.steps,' +
    ' activeTimeMs: Math.round(window.__TIDELINE__.getState().activeTimeMs)})');
  stats.liveAtCapture = JSON.parse(live);
  console.log(JSON.stringify(stats, null, 1));
  results[frame] = stats;
  await evaluate('window.__V21__.resume = ' + JSON.stringify(frame));
}

const driverLog = await evaluate('JSON.stringify(window.__V21__.log)');
results.driverLog = JSON.parse(driverLog);
console.log('driver log:', results.driverLog.join(' | '));

// Levels menu frame, same staging the game ships for it.
await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/?shot=levels' }, sessionId);
{
  const start = Date.now();
  let stats = null;
  while (Date.now() - start < 60000) {
    await new Promise((r) => setTimeout(r, 300));
    const value = await evaluate(
      'window.__TIDELINE_SHOT__ && window.__TIDELINE_SHOT__.ready ? JSON.stringify(window.__TIDELINE_SHOT__) : null');
    if (value) { stats = JSON.parse(value); break; }
  }
  if (!stats) throw new Error('levels frame never became ready');
  await new Promise((r) => setTimeout(r, 350));
  stats.bytes = await capture('4-levels.jpg');
  console.log(JSON.stringify(stats, null, 1));
  results.levels = stats;
}

writeFileSync(statsPath, JSON.stringify(results, null, 2));
console.log('capture v2.1 done; stats at ' + statsPath);

ws.close();
chrome.kill('SIGTERM');
server.close();
process.exit(0);
