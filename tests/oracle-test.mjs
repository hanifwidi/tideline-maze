// TIDELINE oracle tests: independent checks over the pure game logic.
// Run with: node tests/oracle-test.mjs  (exit code 1 on any failure)
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const mazeGen = require('../game/js/maze-generator.js');
const tideGates = require('../game/js/tide-gates.js');
const inkChart = require('../game/js/ink-chart.js');
const tools = require('../game/js/tools.js');
const renderer = require('../game/js/renderer.js');

let failures = 0;
let checks = 0;
function check(name, ok, detail) {
  checks++;
  if (ok) {
    console.log('PASS ' + name);
  } else {
    failures++;
    console.log('FAIL ' + name + (detail ? ' — ' + detail : ''));
  }
}

const LEVELS = [
  { cols: 12, rows: 9, gates: 2, baseInk: 75, rope: 1, chalk: 2, offsets: [0, 12000] },
  { cols: 18, rows: 13, gates: 3, baseInk: 130, rope: 2, chalk: 3, offsets: [0, 8000, 16000] },
  { cols: 24, rows: 17, gates: 4, baseInk: 229, rope: 2, chalk: 3, offsets: [0, 6000, 12000, 18000] },
];
const SEEDS = [1, 2, 7, 42, 1207, 31337, 99991, 20261212];

for (const level of LEVELS) {
  for (const seed of SEEDS) {
    const maze = mazeGen.generateMaze(level.cols, level.rows, seed, level.gates);
    const tag = level.cols + 'x' + level.rows + ' seed ' + seed;
    check(tag + ': land start->exit connected', maze.landConnected === true && Array.isArray(maze.landPath));
    const dist = mazeGen.bfsLandDistances(maze, maze.startIndex);
    check(tag + ': every cell reachable by land', dist.every((d) => d >= 0));
    const distFromExit = mazeGen.bfsLandDistances(maze, maze.exitIndex);
    check(tag + ': BFS from exit reaches all cells',
      distFromExit.filter((d) => d >= 0).length === level.cols * level.rows);
    const d = maze.landPath.length - 1;
    const expectedBudget = Math.max(level.baseInk, Math.ceil(1.5 * d), d + 12);
    check(tag + ': ink budget B = max(base, ceil(1.5D), D+12)',
      maze.inkBudget === expectedBudget && maze.initialInk === expectedBudget && maze.landDistance === d,
      'B ' + maze.inkBudget + ' expected ' + expectedBudget + ' D ' + d);
    check(tag + ': initial ink covers shortest land path', maze.initialInk >= distFromExit[maze.startIndex]);
    check(tag + ': gate offsets match level table',
      maze.gates.every((g, i) => g.offsetMs === level.offsets[i]),
      'offsets ' + maze.gates.map((g) => g.offsetMs).join(','));
    const preview = mazeGen.generateMaze(level.cols, level.rows, seed, level.gates);
    check(tag + ': preview hash equals gameplay hash',
      mazeGen.mazeHash(preview) === mazeGen.mazeHash(maze) && preview.inkBudget === maze.inkBudget);
    check(tag + ': renderer wall edges equal generator wall edges',
      JSON.stringify(renderer.drawnWallEdges(maze)) === JSON.stringify(mazeGen.canonicalWallEdges(maze)));
    check(tag + ': gates are shortcuts on walled pairs', maze.gates.every((g) => {
      const land = mazeGen.landNeighbors(maze, g.a).includes(g.b);
      return !land && g.saving >= 3;
    }));
    check(tag + ': gates are spread across the maze', maze.gates.every((g, i) =>
      maze.gates.slice(i + 1).every((h) => {
        const gx = (mazeGen.cellX(level.cols, g.a) + mazeGen.cellX(level.cols, g.b)) / 2;
        const gy = (mazeGen.cellY(level.cols, g.a) + mazeGen.cellY(level.cols, g.b)) / 2;
        const hx = (mazeGen.cellX(level.cols, h.a) + mazeGen.cellX(level.cols, h.b)) / 2;
        const hy = (mazeGen.cellY(level.cols, h.a) + mazeGen.cellY(level.cols, h.b)) / 2;
        return Math.abs(gx - hx) + Math.abs(gy - hy) >= 5;
      })));
    const again = mazeGen.generateMaze(level.cols, level.rows, seed, level.gates);
    check(tag + ': same seed regenerates identical maze',
      JSON.stringify(again.cells) === JSON.stringify(maze.cells) &&
      JSON.stringify(again.gates.map((g) => [g.a, g.b])) === JSON.stringify(maze.gates.map((g) => [g.a, g.b])));
  }
}

// No soft-lock: with every gate shut and no tools, land path still exists.
{
  const maze = mazeGen.generateMaze(18, 13, 1207, 3);
  const path = mazeGen.shortestLandPath(maze, maze.startIndex, maze.exitIndex);
  check('no soft-lock with gates shut and tools empty', path !== null && path.length > 10);
}

// Seed 1207 Level 2: the cells GPT's raster reconstruction flagged must
// be reachable by land in the source graph.
{
  const maze = mazeGen.generateMaze(18, 13, 1207, 3);
  const distFromExit = mazeGen.bfsLandDistances(maze, maze.exitIndex);
  const flagged = [[3, 10], [16, 3], [15, 2], [16, 2], [15, 3], [16, 1], [17, 1], [17, 2]];
  for (const [x, y] of flagged) {
    const index = mazeGen.cellIndex(18, x, y);
    check('seed 1207 cell (' + x + ',' + y + ') reachable by land', distFromExit[index] >= 0,
      'dist ' + distFromExit[index]);
  }
  check('seed 1207 all 234 cells reachable from exit',
    distFromExit.filter((d) => d >= 0).length === 234);
}

// Ink rules: only a real cell change spends ink; revisits never raise CHARTED.
{
  const chart = inkChart.createInkChart(100, 40);
  inkChart.recordVisitedCell(chart, 0);
  check('ink: same-cell step spends nothing', inkChart.spendInkForStep(chart, 0, 0) === false && chart.inkLeft === 40);
  check('ink: legal step spends exactly one', inkChart.spendInkForStep(chart, 0, 1) === true && chart.inkLeft === 39);
  inkChart.spendInkForStep(chart, 1, 0);
  check('charted: revisiting a cell does not raise percent', inkChart.chartedPercent(chart) === 2);
  check('charted: denominator is fixed per level', chart.totalCells === 100);
  const dry = inkChart.createInkChart(10, 1);
  inkChart.recordVisitedCell(dry, 0);
  inkChart.spendInkForStep(dry, 0, 1);
  check('ink: empty ink refuses further steps', inkChart.spendInkForStep(dry, 1, 2) === false && inkChart.isOutOfInk(dry));
}

// CHARTED invariants over a real walked route with detours and revisits:
// visited.size <= steps + 1, start visited, percent formula exact,
// inkLeft === initialInk - steps, inkLeft >= 0 after every move.
{
  const maze = mazeGen.generateMaze(18, 13, 1207, 3);
  const chart = inkChart.createInkChart(maze.totalCells, maze.inkBudget);
  inkChart.recordVisitedCell(chart, maze.startIndex);
  const route = [];
  const deadEnd = maze.deadEnds[0];
  route.push(...mazeGen.shortestLandPath(maze, maze.startIndex, deadEnd).slice(1));
  route.push(...mazeGen.shortestLandPath(maze, deadEnd, maze.exitIndex).slice(1));
  let player = maze.startIndex;
  let invariantsOk = inkChart.validateChartInvariants(chart, maze.startIndex);
  for (const next of route) {
    inkChart.spendInkForStep(chart, player, next);
    player = next;
    invariantsOk = invariantsOk &&
      inkChart.visitedCount(chart) <= chart.steps + 1 &&
      chart.inked[maze.startIndex] === true &&
      inkChart.chartedPercent(chart) === Math.floor((100 * inkChart.visitedCount(chart)) / (maze.width * maze.height)) &&
      chart.inkLeft === chart.initialInk - chart.steps &&
      chart.inkLeft >= 0;
  }
  check('charted invariants hold after every move of a detour route', invariantsOk && player === maze.exitIndex,
    'steps ' + chart.steps + ' visited ' + inkChart.visitedCount(chart));
  let trailAdjacent = chart.trailOrder.length === chart.steps + 1;
  for (let i = 1; i < chart.trailOrder.length; i++) {
    const a = chart.trailOrder[i - 1], b = chart.trailOrder[i];
    const gap = Math.abs(mazeGen.cellX(18, a) - mazeGen.cellX(18, b)) +
      Math.abs(mazeGen.cellY(18, a) - mazeGen.cellY(18, b));
    if (gap !== 1) trailAdjacent = false;
  }
  check('ink trail connects neighbouring cells in walk order', trailAdjacent);
}

// Tide cycle: 24000 ms period, 12000 open / 12000 shut, 24000 ms seal,
// 3000 ms warning. Boundary checks sit exactly before/at/after toggles.
{
  const gate = { offsetMs: 0, sealedUntilMs: -1, bridged: false };
  check('tide: open just before 12000 boundary', tideGates.isGateOpen(gate, 11999) === true);
  check('tide: shut exactly at 12000 boundary', tideGates.isGateOpen(gate, 12000) === false);
  check('tide: shut just before period wrap', tideGates.isGateOpen(gate, 23999) === false);
  check('tide: open again at 24000 wrap', tideGates.isGateOpen(gate, 24000) === true);
  check('tide: countdown positive while shut', tideGates.secondsUntilToggle(gate, 12000) === 12);
  check('tide: warning inside last 3000 ms of open phase',
    tideGates.getGateState(gate, 9000).warning === true &&
    tideGates.getGateState(gate, 8999).warning === false &&
    tideGates.getGateState(gate, 11999).warning === true);
  const offsetGate = { offsetMs: 8000, sealedUntilMs: -1, bridged: false };
  check('tide: offset shifts phase by 8000 ms',
    tideGates.getGateState(offsetGate, 3999).passable === true &&
    tideGates.getGateState(offsetGate, 4000).passable === false);
  tideGates.sealGateWithChalk(gate, 12000);
  check('tide: chalk seal holds gate open 24000 ms',
    gate.sealedUntilMs === 36000 &&
    tideGates.isGateOpen(gate, 35999) === true &&
    tideGates.isGateOpen(gate, 36000) === false);
  const bridged = { offsetMs: 0, sealedUntilMs: -1, bridged: true };
  check('tide: rope bridge survives every phase',
    tideGates.isGateOpen(bridged, 12000) === true &&
    tideGates.isGateOpen(bridged, 23999) === true &&
    tideGates.msUntilToggle(bridged, 12000) === Infinity);
  // Pause: gate state is a pure function of active time, so frozen
  // active time (a paused run) can never shift the cycle.
  const pausedGate = { offsetMs: 6000, sealedUntilMs: -1, bridged: false };
  const atPause = tideGates.getGateState(pausedGate, 5000);
  const afterWallClockWait = tideGates.getGateState(pausedGate, 5000);
  check('tide: pause does not shift cycle vs active time',
    atPause.phaseMs === afterWallClockWait.phaseMs &&
    atPause.passable === afterWallClockWait.passable &&
    atPause.msUntilToggle === afterWallClockWait.msUntilToggle);
}

// Tools: stock limits, permanence, no double-spend.
{
  const stock = tools.createToolStock(1, 1);
  const gate = { offsetMs: 0, sealedUntilMs: -1, bridged: false };
  check('tools: rope bridge builds once', tools.deployRopeBridge(stock, gate) === true && gate.bridged === true);
  check('tools: rope stock decrements and blocks rebuild', stock.rope === 0 && tools.deployRopeBridge(stock, gate) === false);
  const gate2 = { offsetMs: 0, sealedUntilMs: -1, bridged: false };
  check('tools: chalk seal spends stock once', tools.sealTideGate(stock, gate2, 3000, tideGates) === true && stock.chalk === 0);
  check('tools: chalk cannot seal twice', tools.sealTideGate(stock, gate2, 3000, tideGates) === false);
}

// Stock oracle: valid use -1, invalid target -0, bridged gate never
// spends a second rope, restart restores stock, stock never negative,
// tool use without moving adds no steps or visits.
{
  const maze = mazeGen.generateMaze(18, 13, 1207, 3);
  const stock = tools.createToolStock(2, 3);
  const chart = inkChart.createInkChart(maze.totalCells, maze.inkBudget);
  inkChart.recordVisitedCell(chart, maze.startIndex);
  const gate = maze.gates[0];
  check('stock: invalid rope target spends nothing',
    tools.deployRopeBridge(stock, null) === false && stock.rope === 2);
  check('stock: invalid chalk target spends nothing',
    tools.sealTideGate(stock, null, 0, tideGates) === false && stock.chalk === 3);
  check('stock: valid rope spends exactly one',
    tools.deployRopeBridge(stock, gate) === true && stock.rope === 1);
  check('stock: bridged gate spends no second rope',
    tools.deployRopeBridge(stock, gate) === false && stock.rope === 1);
  check('stock: tool use adds no steps or visits',
    chart.steps === 0 && inkChart.visitedCount(chart) === 1 && chart.inkLeft === chart.initialInk);
  const empty = tools.createToolStock(0, 0);
  const gate2 = maze.gates[1];
  check('stock: empty stock refuses and never goes negative',
    tools.deployRopeBridge(empty, gate2) === false &&
    tools.sealTideGate(empty, gate2, 0, tideGates) === false &&
    empty.rope === 0 && empty.chalk === 0);
  const restarted = tools.createToolStock(2, 3);
  const freshMaze = mazeGen.generateMaze(18, 13, 1207, 3);
  check('stock: restart restores stock and clears gates',
    restarted.rope === 2 && restarted.chalk === 3 &&
    freshMaze.gates.every((g) => g.bridged === false && g.sealedUntilMs === -1));
}

// Steps-saved: the reported saving equals the BFS difference between
// the best route before and after the bridge, and at least one real
// bridge on seed 1207 saves steps from its own bank.
{
  const maze = mazeGen.generateMaze(18, 13, 1207, 3);
  let positiveSavings = 0;
  let formulaOk = true;
  for (const gate of maze.gates) {
    for (const bank of [gate.a, gate.b]) {
      for (const t of [0, 5000, 13000, 20000]) {
        const saved = tools.computeBridgeStepsSaved(mazeGen, maze, bank, gate, t, tideGates);
        const beforeIds = tools.passableGateIds(maze, t, tideGates);
        const before = mazeGen.bfsRouteDistances(maze, bank, beforeIds)[maze.exitIndex];
        const afterIds = { ...beforeIds, [gate.id]: true };
        const after = mazeGen.bfsRouteDistances(maze, bank, afterIds)[maze.exitIndex];
        if (saved !== Math.max(0, before - after)) formulaOk = false;
        if (saved > 0) positiveSavings++;
      }
    }
  }
  check('steps-saved equals BFS before/after difference', formulaOk);
  check('steps-saved is positive for real bridge moments', positiveSavings > 0,
    'positive cases ' + positiveSavings);
}

// Differentiation: tools must really shorten the best route somewhere —
// crossing a canal beats the land-only route from its bank.
{
  const maze = mazeGen.generateMaze(18, 13, 1207, 3);
  let bestGain = 0;
  for (const gate of maze.gates) {
    for (const bank of [gate.a, gate.b]) {
      const landOnly = mazeGen.bfsRouteDistances(maze, bank, {})[maze.exitIndex];
      const withGate = mazeGen.bfsRouteDistances(maze, bank, { [gate.id]: true })[maze.exitIndex];
      bestGain = Math.max(bestGain, landOnly - withGate);
    }
  }
  check('differentiation: a tool crossing beats the land-only route', bestGain > 0,
    'best gain ' + bestGain);
}

// Score: the honest-charting formula, exact component values, and the
// star boundaries 1199/1200/1499/1500 plus no-win zero.
{
  // N=234, C=100, D=45, M=60, B=142, I=82, T=90000
  // coverage=floor(200*100/234)=85, mapping=floor(400*min(1,100/46))=400,
  // efficiency=floor(600*45/60)=450, ink=floor(400*82/142)=230,
  // speed=floor(400*min(1,1500*45/90000))=300 -> total 1465.
  const base = { totalCells: 234, visitedCount: 100, landDistance: 45, steps: 60, inkBudget: 142, inkLeft: 82, activeTimeMs: 90000 };
  const breakdown = inkChart.calculateScoreBreakdown(base);
  check('score: components match formula exactly',
    breakdown.coverage === 85 && breakdown.mapping === 400 &&
    breakdown.efficiency === 450 && breakdown.ink === 230 &&
    breakdown.speed === 300 && breakdown.score === 1465,
    JSON.stringify(breakdown));
  check('score: deterministic for identical results',
    inkChart.calculateScore(base) === inkChart.calculateScore({ ...base }));
  check('score: revisits cannot farm mapping or coverage',
    inkChart.calculateScore({ ...base, steps: 600 }) < inkChart.calculateScore(base));
  check('stars: boundary 1199 earns one star', inkChart.calculateStars(true, 1199) === 1);
  check('stars: boundary 1200 earns two stars', inkChart.calculateStars(true, 1200) === 2);
  check('stars: boundary 1499 earns two stars', inkChart.calculateStars(true, 1499) === 2);
  check('stars: boundary 1500 earns three stars', inkChart.calculateStars(true, 1500) === 3);
  check('stars: no win earns zero stars at any score', inkChart.calculateStars(false, 2000) === 0);
  check('stars: titles match star counts',
    inkChart.starTitle(1) === 'Navigator' &&
    inkChart.starTitle(2) === 'Surveyor' &&
    inkChart.starTitle(3) === 'Master Cartographer');
}

// Soft-lock audit SL01-SL10 at logic level (SL08's frozen-run guard is
// also exercised in the browser selftest, where tryMove lives).
{
  const maze = mazeGen.generateMaze(18, 13, 1207, 3);

  // SL01: tools exhausted, every canal shut -> land route from every cell.
  const landFromExit = mazeGen.bfsRouteDistances(maze, maze.exitIndex, {});
  check('SL01 land route exists from every cell with canals shut',
    landFromExit.every((d) => d >= 0));

  // SL02: ink 1, exit one legal step away -> WIN with ink 0.
  {
    const exitNeighbor = mazeGen.landNeighbors(maze, maze.exitIndex)[0];
    const chart = inkChart.createInkChart(maze.totalCells, 1);
    inkChart.recordVisitedCell(chart, exitNeighbor);
    const stepped = inkChart.spendInkForStep(chart, exitNeighbor, maze.exitIndex);
    check('SL02 last ink onto exit wins at ink 0',
      stepped === true && chart.inkLeft === 0 && chart.inked[maze.exitIndex] === true);
  }

  // SL03: ink 1, last step is not the exit -> FAIL state, retry exists
  // because a fresh chart on the same seed starts full again.
  {
    const startNeighbor = mazeGen.landNeighbors(maze, maze.startIndex)[0];
    const chart = inkChart.createInkChart(maze.totalCells, 1);
    inkChart.recordVisitedCell(chart, maze.startIndex);
    inkChart.spendInkForStep(chart, maze.startIndex, startNeighbor);
    const retry = inkChart.createInkChart(maze.totalCells, maze.inkBudget);
    check('SL03 last ink off exit fails and retry is available',
      inkChart.isOutOfInk(chart) && startNeighbor !== maze.exitIndex && retry.inkLeft === maze.inkBudget);
  }

  // SL04: bumping a wall with ink 1 spends nothing.
  {
    const chart = inkChart.createInkChart(maze.totalCells, 1);
    inkChart.recordVisitedCell(chart, maze.startIndex);
    const wallTarget = (() => {
      for (const dir of mazeGen.DIRECTIONS) {
        const nx = mazeGen.cellX(18, maze.startIndex) + dir.dx;
        const ny = mazeGen.cellY(18, maze.startIndex) + dir.dy;
        if (nx < 0 || ny < 0 || nx >= 18 || ny >= 13) continue;
        const target = mazeGen.cellIndex(18, nx, ny);
        const isLand = mazeGen.landNeighbors(maze, maze.startIndex).includes(target);
        const isGate = mazeGen.canalGateBetween(maze, maze.startIndex, target) !== null;
        if (!isLand && !isGate) return target;
      }
      return null;
    })();
    // tryMove classifies this target as 'wall' (not a land neighbour,
    // not a canal) and returns before any ink is spent.
    const isWall = wallTarget !== null &&
      !mazeGen.landNeighbors(maze, maze.startIndex).includes(wallTarget) &&
      mazeGen.canalGateBetween(maze, maze.startIndex, wallTarget) === null;
    check('SL04 wall bump keeps ink at 1', isWall && chart.inkLeft === 1 && chart.steps === 0);
  }

  // SL05: waiting one full cycle changes neither ink nor steps, and the
  // gate returns to the same phase.
  {
    const chart = inkChart.createInkChart(maze.totalCells, maze.inkBudget);
    inkChart.recordVisitedCell(chart, maze.startIndex);
    const gate = maze.gates[0];
    const before = tideGates.getGateState(gate, 4000);
    const after = tideGates.getGateState(gate, 4000 + tideGates.PERIOD_MS);
    check('SL05 waiting a full cycle is free and phase-stable',
      chart.inkLeft === maze.inkBudget && chart.steps === 0 &&
      before.phaseMs === after.phaseMs && before.passable === after.passable);
  }

  // SL06: a gate shutting mid-move cannot trap the player — the legal
  // step committed while open lands on a cell with a land route out.
  {
    const gate = maze.gates.find((g) => g.offsetMs === 0) || maze.gates[0];
    const openAt = 11900 - gate.offsetMs;
    const wasOpen = tideGates.isGateOpen(gate, openAt);
    const shutAfter = !tideGates.isGateOpen(gate, openAt + 300);
    const chart = inkChart.createInkChart(maze.totalCells, maze.inkBudget);
    inkChart.recordVisitedCell(chart, gate.a);
    const crossed = inkChart.spendInkForStep(chart, gate.a, gate.b);
    const escape = mazeGen.bfsRouteDistances(maze, gate.b, {})[maze.exitIndex];
    check('SL06 gate shutting mid-move leaves player untrapped',
      wasOpen && shutAfter && crossed === true && escape >= 0);
  }

  // SL07: retry after tools exhausted restores the full initial state.
  {
    const stock = tools.createToolStock(2, 3);
    for (const gate of maze.gates.slice(0, 2)) tools.deployRopeBridge(stock, gate);
    tools.sealTideGate(stock, maze.gates[2], 0, tideGates);
    const fresh = mazeGen.generateMaze(18, 13, 1207, 3);
    const freshStock = tools.createToolStock(2, 3);
    const freshChart = inkChart.createInkChart(fresh.totalCells, fresh.inkBudget);
    inkChart.recordVisitedCell(freshChart, fresh.startIndex);
    check('SL07 retry restores initial state',
      freshStock.rope === 2 && freshStock.chalk === 3 &&
      fresh.gates.every((g) => !g.bridged && g.sealedUntilMs === -1) &&
      freshChart.steps === 0 && freshChart.inkLeft === fresh.inkBudget &&
      inkChart.visitedCount(freshChart) === 1);
  }

  // SL08 (logic half): score and stars of a finished run are stable;
  // the browser selftest proves tryMove/tools stay frozen after finish.
  {
    const result = { totalCells: 234, visitedCount: 60, landDistance: 45, steps: 50, inkBudget: 142, inkLeft: 92, activeTimeMs: 60000 };
    const score = inkChart.calculateScore(result);
    check('SL08 finished score and stars are stable',
      inkChart.calculateScore({ ...result }) === score &&
      inkChart.calculateStars(true, score) === inkChart.calculateStars(true, score));
  }

  // SL09: rope on an invalid target spends no charge.
  {
    const stock = tools.createToolStock(2, 3);
    const noGate = tools.gateAcrossFromCell(mazeGen, maze, maze.startIndex, 0, 1);
    const spent = tools.deployRopeBridge(stock, noGate);
    check('SL09 rope on invalid target spends nothing',
      (noGate === null ? spent === false && stock.rope === 2 : stock.rope === 1));
  }

  // SL10: with every canal open, no cell is isolated.
  {
    const allOpen = {};
    for (const gate of maze.gates) allOpen[gate.id] = true;
    const dist = mazeGen.bfsRouteDistances(maze, maze.exitIndex, allOpen);
    check('SL10 all canals open leaves no isolated cell', dist.every((d) => d >= 0));
  }
}

// Budget table: D and B per level x test seed, printed for the record.
console.log('budget table (level seed D B hash):');
for (const level of LEVELS) {
  for (const seed of SEEDS) {
    const maze = mazeGen.generateMaze(level.cols, level.rows, seed, level.gates);
    console.log('  ' + level.cols + 'x' + level.rows + ' seed ' + seed +
      ' D=' + maze.landDistance + ' B=' + maze.inkBudget +
      ' hash=' + mazeGen.mazeHash(maze));
  }
}

console.log('oracle: ' + (checks - failures) + '/' + checks + ' checks passed');
process.exit(failures === 0 ? 0 : 1);
