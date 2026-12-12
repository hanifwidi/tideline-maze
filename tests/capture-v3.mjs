// TIDELINE v3 screenshot capture (13 Dec repair): one real Level 2
// seed 24808 exploration run played through the game's own tryMove and
// keyboard tool handlers in headless Chrome. The driver explores with
// the same value-targeting policy proven in the offline planner
// (fresh cells per step), builds a rope bridge, bumps a shut tide gate
// and seals it, charts past 44% with the lighthouse in reach for the
// cover, then finishes with a coherent two-star Surveyor panel.
// A second real run on Level 3 (seed 532) supplies the fourth frame:
// mid-run gameplay at the largest maze size instead of the menu.
// Nothing is inked, teleported or timed artificially: the driver only
// calls tryMove and dispatches the same T/C keys a player presses, and
// waits in real active time for tide moments. Between frames the
// driver stops stepping while Chrome captures; the run clock keeps
// honest active time throughout.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';

const repoRoot = new URL('../', import.meta.url).pathname;
const gameRoot = join(repoRoot, 'game');
const shotsDir = join(repoRoot, 'screenshots');
const statsPath = join(repoRoot, '..', 'hidden_files', 'shot-stats-v3.json');
const PORT = 8798;
const CDP_PORT = 9338;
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

// In-page adaptive driver: mirrors the offline planner policy live.
const DRIVER = `
(function () {
  var TL = window.TL;
  var mazeGen = TL.mazeGenerator, tideGates = TL.tideGates;
  var inkChart = TL.inkChart, tools = TL.tools;
  var api = window.__TIDELINE__;
  var V = { frames: {}, resume: null, log: [], error: null, phase: 'explore', done: false };
  window.__V3__ = V;
  function log(msg) { V.log.push(msg); }
  function state() { return api.getState(); }
  function key(k) { document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); }
  function passableIds(st) {
    var ids = {};
    for (var i = 0; i < st.maze.gates.length; i++) {
      if (tideGates.getGateState(st.maze.gates[i], st.activeTimeMs).passable) ids[st.maze.gates[i].id] = true;
    }
    return ids;
  }
  function stableIds(st) {
    var ids = {};
    for (var i = 0; i < st.maze.gates.length; i++) {
      var g = st.maze.gates[i];
      if (g.bridged || tideGates.isGateSealed(g, st.activeTimeMs)) ids[g.id] = true;
    }
    return ids;
  }
  function bfsTree(st, ids) {
    var parent = new Array(st.maze.totalCells).fill(-2);
    var dist = new Array(st.maze.totalCells).fill(-1);
    parent[st.playerIndex] = -1; dist[st.playerIndex] = 0;
    var q = [st.playerIndex];
    while (q.length) {
      var cur = q.shift();
      var nbs = mazeGen.routeNeighbors(st.maze, cur, ids);
      for (var j = 0; j < nbs.length; j++) {
        if (dist[nbs[j]] === -1) { dist[nbs[j]] = dist[cur] + 1; parent[nbs[j]] = cur; q.push(nbs[j]); }
      }
    }
    return { parent: parent, dist: dist };
  }
  function pathFrom(parent, target) {
    var p = [], c = target;
    while (c !== -1 && c !== -2) { p.push(c); c = parent[c]; }
    return p.reverse();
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
      ' charted=' + snap.chartedPercent + ' t=' + snap.activeTimeMs + ' msg=' + snap.message);
    return snap;
  }
  function holdFor(frame) {
    // Pause stepping until the capture side resumes this frame.
    V.hold = frame;
    snapshot(frame);
  }
  api.resetRun(1, 24808);
  var finishWaitStart = 0;
  var timer = setInterval(function () {
    if (V.error) { clearInterval(timer); return; }
    var st = state();
    if (!st) return;
    if (V.hold) {
      if (V.resume === V.hold) { V.resume = null; V.hold = null; }
      else return;
    }
    if (st.screen === 'finished') {
      if (!finishWaitStart) finishWaitStart = performance.now();
      if (performance.now() - finishWaitStart > 2100) {
        clearInterval(timer);
        V.done = true;
        snapshot('finish');
      }
      return;
    }
    if (st.screen !== 'playing') { V.error = 'screen ' + st.screen; return; }
    var C = inkChart.visitedCount(st.chart);
    var ids = passableIds(st);
    var tree = bfsTree(st, ids);
    var dist = tree.dist, parent = tree.parent;
    var homePath = mazeGen.bfsRoutePath(st.maze, st.playerIndex, st.maze.exitIndex, stableIds(st));
    var distHome = homePath ? homePath.length - 1 : 9999;

    // Tide bump moment takes priority over tool use.
    if (V.phase === 'tide' && !V.frames.tide) {
      var bg = null;
      for (var bi = 0; bi < st.maze.gates.length; bi++) {
        var cand = st.maze.gates[bi];
        if ((cand.a === st.playerIndex || cand.b === st.playerIndex) &&
            !tideGates.getGateState(cand, st.activeTimeMs).passable) { bg = cand; break; }
      }
      if (bg) {
        var far = bg.a === st.playerIndex ? bg.b : bg.a;
        var dx = mazeGen.cellX(st.maze.cols, far) - mazeGen.cellX(st.maze.cols, st.playerIndex);
        var dy = mazeGen.cellY(st.maze.cols, far) - mazeGen.cellY(st.maze.cols, st.playerIndex);
        var beforeIdx = st.playerIndex;
        api.tryMove(dx, dy);
        if (state().playerIndex !== beforeIdx) {
          // The gate opened between the check and the step: crossed
          // honestly, no bump moment. Keep hunting for a shut gate.
          log('gate opened during bump attempt; retrying');
          return;
        }
        var msg = (document.getElementById('message-line') || {}).textContent || '';
        if (msg.indexOf('Gate shut') !== 0) { V.error = 'tide bump message: ' + msg; return; }
        holdFor('tide');
        V.phase = 'tide-seal';
        return;
      }
    }
    if (V.phase === 'tide-seal') {
      key('c');
      var sealedAny = st.maze.gates.some(function (g) { return tideGates.isGateSealed(g, state().activeTimeMs); });
      if (!sealedAny) { V.error = 'seal after bump failed'; return; }
      log('sealed after bump t=' + Math.round(state().activeTimeMs));
      V.phase = 'explore';
      return;
    }

    // Tool opportunities at current cell.
    for (var gi = 0; gi < st.maze.gates.length; gi++) {
      var g = st.maze.gates[gi];
      if (g.a !== st.playerIndex && g.b !== st.playerIndex) continue;
      if (tideGates.getGateState(g, st.activeTimeMs).passable) continue;
      if (st.stock.rope > 0 && st.stock.bridgesBuilt < 1) {
        var saved = tools.computeBridgeStepsSaved(mazeGen, st.maze, st.playerIndex, g, st.activeTimeMs, tideGates);
        if (saved >= 4) {
          key('t');
          if (!g.bridged) { V.error = 'bridge failed'; return; }
          log('bridged g' + g.id + ' saved=' + saved + ' t=' + Math.round(st.activeTimeMs) + ' C=' + C);
          return;
        }
      }
      if (st.stock.chalk > 0 && st.stock.sealsUsed < 2 && V.phase !== 'home') {
        var farC = g.a === st.playerIndex ? g.b : g.a;
        var dFar = mazeGen.bfsRouteDistances(st.maze, farC, ids)[st.maze.exitIndex];
        var dHere = dist[st.maze.exitIndex];
        if (dFar >= 0 && dHere - (dFar + 1) >= 6) {
          key('c');
          if (!tideGates.isGateSealed(g, state().activeTimeMs)) { V.error = 'seal failed'; return; }
          log('sealed g' + g.id + ' t=' + Math.round(st.activeTimeMs) + ' C=' + C);
          return;
        }
      }
    }

    // Phase transitions.
    if (V.phase === 'explore') {
      if (!V.frames.tide && C >= 55 && st.chart.inkLeft >= distHome + 30) V.phase = 'tide';
      else if (V.frames.cover && (st.chart.inkLeft <= distHome + 15 || C >= 126)) V.phase = 'home';
      else if (!V.frames.cover && st.chart.inkLeft <= distHome + 4) V.phase = 'home';
    }
    if (V.phase === 'tide' && st.chart.inkLeft <= distHome + 10) V.phase = 'explore';

    var target = null;
    if (V.phase === 'home') target = st.maze.exitIndex;
    else if (V.phase === 'tide') {
      var best = Infinity;
      for (var ti = 0; ti < st.maze.gates.length; ti++) {
        var tg = st.maze.gates[ti];
        if (tideGates.getGateState(tg, st.activeTimeMs).passable) continue;
        var banks = [tg.a, tg.b];
        for (var bk = 0; bk < banks.length; bk++) {
          if (dist[banks[bk]] >= 0 && dist[banks[bk]] < best) { best = dist[banks[bk]]; target = banks[bk]; }
        }
      }
      if (target === null) V.phase = 'explore';
    }
    if (V.phase === 'explore') {
      if (st.stock.bridgesBuilt === 0 && C >= 25) {
        var bestB = Infinity;
        for (var hi = 0; hi < st.maze.gates.length; hi++) {
          var hg = st.maze.gates[hi];
          if (hg.bridged || tideGates.getGateState(hg, st.activeTimeMs).passable) continue;
          var hb = [hg.a, hg.b];
          for (var hj = 0; hj < hb.length; hj++) {
            if (dist[hb[hj]] >= 0 && dist[hb[hj]] < bestB) { bestB = dist[hb[hj]]; target = hb[hj]; }
          }
        }
      }
      if (target === null) {
        var bestVal = -1;
        for (var ci = 0; ci < st.maze.totalCells; ci++) {
          if (st.chart.inked[ci] || dist[ci] <= 0) continue;
          var p = pathFrom(parent, ci);
          var fresh = 0;
          for (var pi = 0; pi < p.length; pi++) if (!st.chart.inked[p[pi]]) fresh++;
          var val = fresh / (dist[ci] + 2);
          if (val > bestVal) { bestVal = val; target = ci; }
        }
        if (target === null) return; // wait for a gate to open
      }
    }
    if (target === null) return;
    var path = pathFrom(parent, target);
    if (!path || path.length < 2) return;
    var next = path[1];
    var mx = mazeGen.cellX(st.maze.cols, next) - mazeGen.cellX(st.maze.cols, st.playerIndex);
    var my = mazeGen.cellY(st.maze.cols, next) - mazeGen.cellY(st.maze.cols, st.playerIndex);
    if (!api.tryMove(mx, my)) return;
    var st2 = state();
    var C2 = inkChart.visitedCount(st2.chart);
    if (!V.frames.cover && C2 >= 105 && st2.stock.bridgesBuilt >= 1) {
      var anyOpen = st2.maze.gates.some(function (g2) { return tideGates.isGateOpen(g2, st2.activeTimeMs); });
      var dExit = mazeGen.bfsRouteDistances(st2.maze, st2.playerIndex, passableIds(st2))[st2.maze.exitIndex];
      if (anyOpen && dExit >= 2 && dExit <= 10) {
        log('cover moment C=' + C2 + ' dExit=' + dExit);
        holdFor('cover');
      }
    }
  }, 130);
  return 'driver v3 started';
})()
`;

// Level 3 driver: explore until a rich mid-run moment, then hold.
const DRIVER_L3 = `
(function () {
  var TL = window.TL;
  var mazeGen = TL.mazeGenerator, tideGates = TL.tideGates;
  var inkChart = TL.inkChart, tools = TL.tools;
  var api = window.__TIDELINE__;
  var V = { frames: {}, resume: null, log: [], error: null, done: false };
  window.__V3L3__ = V;
  function log(msg) { V.log.push(msg); }
  function state() { return api.getState(); }
  function key(k) { document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); }
  function passableIds(st) {
    var ids = {};
    for (var i = 0; i < st.maze.gates.length; i++) {
      if (tideGates.getGateState(st.maze.gates[i], st.activeTimeMs).passable) ids[st.maze.gates[i].id] = true;
    }
    return ids;
  }
  function bfsTree(st, ids) {
    var parent = new Array(st.maze.totalCells).fill(-2);
    var dist = new Array(st.maze.totalCells).fill(-1);
    parent[st.playerIndex] = -1; dist[st.playerIndex] = 0;
    var q = [st.playerIndex];
    while (q.length) {
      var cur = q.shift();
      var nbs = mazeGen.routeNeighbors(st.maze, cur, ids);
      for (var j = 0; j < nbs.length; j++) {
        if (dist[nbs[j]] === -1) { dist[nbs[j]] = dist[cur] + 1; parent[nbs[j]] = cur; q.push(nbs[j]); }
      }
    }
    return { parent: parent, dist: dist };
  }
  function pathFrom(parent, target) {
    var p = [], c = target;
    while (c !== -1 && c !== -2) { p.push(c); c = parent[c]; }
    return p.reverse();
  }
  function snapshot(frame) {
    var st = state();
    var snap = {
      frame: frame, steps: st.chart.steps,
      visited: inkChart.visitedCount(st.chart),
      chartedPercent: inkChart.chartedPercent(st.chart),
      inkLeft: st.chart.inkLeft, inkBudget: st.chart.inkBudget,
      activeTimeMs: Math.round(st.activeTimeMs), playerIndex: st.playerIndex,
      rope: st.stock.rope, chalk: st.stock.chalk,
      bridgesBuilt: st.stock.bridgesBuilt, sealsUsed: st.stock.sealsUsed,
      invariantsHold: inkChart.validateChartInvariants(st.chart, st.maze.startIndex),
      visitedLeStepsPlus1: inkChart.visitedCount(st.chart) <= st.chart.steps + 1,
      inkEqualsBudgetMinusSteps: st.chart.inkLeft === st.chart.initialInk - st.chart.steps,
      chartedFormulaOk: inkChart.chartedPercent(st.chart) ===
        Math.floor((100 * inkChart.visitedCount(st.chart)) / st.chart.totalCells),
      deadEndsTouched: st.maze.deadEnds.filter(function (d) { return st.chart.inked[d] === true; }),
      message: (document.getElementById('message-line') || {}).textContent || '',
      gates: st.maze.gates.map(function (gate) {
        var gs = tideGates.getGateState(gate, st.activeTimeMs);
        return { id: gate.id, a: gate.a, b: gate.b, bridged: gate.bridged, sealed: gs.sealed, passable: gs.passable };
      }),
      score: null, stars: null, breakdown: null
    };
    V.frames[frame] = snap;
    log('ready ' + frame + ' steps=' + snap.steps + ' visited=' + snap.visited + ' charted=' + snap.chartedPercent);
    return snap;
  }
  api.resetRun(2, 532);
  var timer = setInterval(function () {
    if (V.error) { clearInterval(timer); return; }
    var st = state();
    if (!st) return;
    if (V.done) { clearInterval(timer); return; }
    if (st.screen !== 'playing') { V.error = 'screen ' + st.screen; return; }
    var C = inkChart.visitedCount(st.chart);
    var ids = passableIds(st);
    var tree = bfsTree(st, ids);
    var dist = tree.dist, parent = tree.parent;
    for (var gi = 0; gi < st.maze.gates.length; gi++) {
      var g = st.maze.gates[gi];
      if (g.a !== st.playerIndex && g.b !== st.playerIndex) continue;
      if (tideGates.getGateState(g, st.activeTimeMs).passable) continue;
      if (st.stock.rope > 0 && st.stock.bridgesBuilt < 1) {
        var saved = tools.computeBridgeStepsSaved(mazeGen, st.maze, st.playerIndex, g, st.activeTimeMs, tideGates);
        if (saved >= 6) {
          key('t');
          if (!g.bridged) { V.error = 'bridge failed'; return; }
          log('bridged g' + g.id + ' saved=' + saved + ' C=' + C);
          return;
        }
      }
      if (st.stock.chalk > 0 && st.stock.sealsUsed < 2) {
        var farC = g.a === st.playerIndex ? g.b : g.a;
        var dFar = mazeGen.bfsRouteDistances(st.maze, farC, ids)[st.maze.exitIndex];
        var dHere = dist[st.maze.exitIndex];
        if (dFar >= 0 && dHere - (dFar + 1) >= 8) {
          key('c');
          if (!tideGates.isGateSealed(g, state().activeTimeMs)) { V.error = 'seal failed'; return; }
          log('sealed g' + g.id + ' C=' + C);
          return;
        }
      }
    }
    var target = null;
    if (st.stock.bridgesBuilt === 0 && C >= 40) {
      var bestB = Infinity;
      for (var hi = 0; hi < st.maze.gates.length; hi++) {
        var hg = st.maze.gates[hi];
        if (hg.bridged || tideGates.getGateState(hg, st.activeTimeMs).passable) continue;
        var hb = [hg.a, hg.b];
        for (var hj = 0; hj < hb.length; hj++) {
          if (dist[hb[hj]] >= 0 && dist[hb[hj]] < bestB) { bestB = dist[hb[hj]]; target = hb[hj]; }
        }
      }
    }
    if (target === null) {
      var bestVal = -1;
      for (var ci = 0; ci < st.maze.totalCells; ci++) {
        if (st.chart.inked[ci] || dist[ci] <= 0) continue;
        var p = pathFrom(parent, ci);
        var fresh = 0;
        for (var pi = 0; pi < p.length; pi++) if (!st.chart.inked[p[pi]]) fresh++;
        var val = fresh / (dist[ci] + 2);
        if (val > bestVal) { bestVal = val; target = ci; }
      }
      if (target === null) return;
    }
    var path = pathFrom(parent, target);
    if (!path || path.length < 2) return;
    var next = path[1];
    var mx = mazeGen.cellX(st.maze.cols, next) - mazeGen.cellX(st.maze.cols, st.playerIndex);
    var my = mazeGen.cellY(st.maze.cols, next) - mazeGen.cellY(st.maze.cols, st.playerIndex);
    if (!api.tryMove(mx, my)) return;
    var st2 = state();
    var C2 = inkChart.visitedCount(st2.chart);
    if (C2 >= 150 && st2.stock.bridgesBuilt >= 1) {
      var anyOpen = st2.maze.gates.some(function (g2) { return tideGates.isGateOpen(g2, st2.activeTimeMs); });
      if (anyOpen) {
        V.done = true;
        snapshot('level3');
        clearInterval(timer);
      }
    }
    if (st2.chart.steps > 320) { V.error = 'L3 step cap'; }
  }, 130);
  return 'driver L3 started';
})()
`;

await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/' }, sessionId);
await new Promise((r) => setTimeout(r, 1200));
console.log(await evaluate(DRIVER));

const results = {};
const fileFor = { cover: '1-cover.jpg', tide: '2-tide.jpg', finish: '3-finish.jpg' };
const pendingFrames = new Set(['cover', 'tide', 'finish']);
const deadline = Date.now() + 420000;
while (pendingFrames.size && Date.now() < deadline) {
  await new Promise((r) => setTimeout(r, 300));
  const err = await evaluate('window.__V3__ ? window.__V3__.error : "no driver"');
  if (err) throw new Error('driver error: ' + err);
  for (const frame of [...pendingFrames]) {
    const value = await evaluate(
      'window.__V3__ && window.__V3__.frames.' + frame +
      ' ? JSON.stringify(window.__V3__.frames.' + frame + ') : null');
    if (!value) continue;
    const stats = JSON.parse(value);
    await new Promise((r) => setTimeout(r, 350));
    stats.bytes = await capture(fileFor[frame]);
    const live = await evaluate(
      'JSON.stringify({steps: window.__TIDELINE__.getState().chart.steps,' +
      ' activeTimeMs: Math.round(window.__TIDELINE__.getState().activeTimeMs)})');
    stats.liveAtCapture = JSON.parse(live);
    console.log(JSON.stringify(stats, null, 1));
    results[frame] = stats;
    pendingFrames.delete(frame);
    await evaluate('window.__V3__.resume = ' + JSON.stringify(frame));
  }
}
if (pendingFrames.size) throw new Error('frames never became ready: ' + [...pendingFrames].join(','));
const driverLog = await evaluate('JSON.stringify(window.__V3__.log)');
results.driverLog = JSON.parse(driverLog);
console.log('driver log:', results.driverLog.join(' | '));

// Assertions: the repair's whole point.
const assert = (cond, msg) => { if (!cond) throw new Error('ASSERT: ' + msg); };
for (const f of ['cover', 'tide', 'finish']) {
  assert(results[f].invariantsHold, f + ' invariants');
  assert(results[f].visitedLeStepsPlus1, f + ' visited<=steps+1');
  assert(results[f].inkEqualsBudgetMinusSteps, f + ' ink=budget-steps');
  assert(results[f].chartedFormulaOk, f + ' charted formula');
}
assert(results.cover.chartedPercent >= 42, 'cover charted >= 42, got ' + results.cover.chartedPercent);
assert(results.cover.bridgesBuilt >= 1, 'cover has bridge');
assert(results.cover.gates.some((g) => g.passable && !g.bridged), 'cover has an open tide gate');
assert(results.tide.message.indexOf('Gate shut') === 0, 'tide bump message');
assert(results.finish.stars >= 2, 'finish stars >= 2, got ' + results.finish.stars);
assert(results.finish.chartedPercent >= 42, 'finish charted >= 42, got ' + results.finish.chartedPercent);
assert(results.finish.score >= 1200, 'finish score >= 1200, got ' + results.finish.score);

// Level 3 frame.
await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/' }, sessionId);
await new Promise((r) => setTimeout(r, 1200));
console.log(await evaluate(DRIVER_L3));
{
  const start = Date.now();
  let stats = null;
  while (Date.now() - start < 300000) {
    await new Promise((r) => setTimeout(r, 300));
    const err = await evaluate('window.__V3L3__ ? window.__V3L3__.error : "no driver"');
    if (err) throw new Error('L3 driver error: ' + err);
    const value = await evaluate(
      'window.__V3L3__ && window.__V3L3__.frames.level3 ? JSON.stringify(window.__V3L3__.frames.level3) : null');
    if (value) { stats = JSON.parse(value); break; }
  }
  if (!stats) throw new Error('level3 frame never became ready');
  await new Promise((r) => setTimeout(r, 350));
  stats.bytes = await capture('4-level3.jpg');
  console.log(JSON.stringify(stats, null, 1));
  results.level3 = stats;
  assert(stats.invariantsHold, 'level3 invariants');
  assert(stats.chartedPercent >= 30, 'level3 charted >= 30, got ' + stats.chartedPercent);
  assert(stats.bridgesBuilt >= 1, 'level3 has bridge');
  const l3log = await evaluate('JSON.stringify(window.__V3L3__.log)');
  results.level3Log = JSON.parse(l3log);
  console.log('L3 log:', results.level3Log.join(' | '));
}

writeFileSync(statsPath, JSON.stringify(results, null, 2));
console.log('capture v3 done; stats at ' + statsPath);

ws.close();
chrome.kill('SIGTERM');
server.close();
process.exit(0);
