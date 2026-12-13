// TIDELINE main loop: wires the seeded maze, tide canals, ink chart and
// tools into one complete run — chart the sketch, spend ink wisely, bridge
// or seal canals, and reach the gold lighthouse before the ink runs dry.
(function () {
  'use strict';

  var TL = window.TL;
  var mazeGen = TL.mazeGenerator;
  var tideGates = TL.tideGates;
  var inkChart = TL.inkChart;
  var tools = TL.tools;
  var renderer = TL.renderer;
  var hud = TL.hud;
  var sound = TL.sound;

  var LEVELS = [
    { name: 'Level 1 · Harbour Sketch', shortName: 'Harbour Sketch', cols: 12, rows: 9, gates: 2, rope: 1, chalk: 2 },
    { name: 'Level 2 · Canal Quarter', shortName: 'Canal Quarter', cols: 18, rows: 13, gates: 3, rope: 2, chalk: 3 },
    { name: 'Level 3 · The Long Tideline', shortName: 'The Long Tideline', cols: 24, rows: 17, gates: 4, rope: 2, chalk: 3 }
  ];

  var STEP_TWEEN_MS = 120;

  var state = null;
  var canvas = null;
  var ctx = null;
  var lastView = null;
  var tween = null;
  var heldDirection = null;
  var clockBaseMs = 0;
  var clockStamp = 0;

  function randomSeed() {
    return Math.floor(Math.random() * 900000) + 1000;
  }

  // Starts a fresh run: regenerates the maze from the seed, restores the
  // full tool stock, clears bridges and seals, and records the start
  // cell as the first visited cell. Retry uses this same path, so a
  // restarted run is identical to a first run on the same seed.
  function resetRun(levelIndex, seed) {
    var level = LEVELS[levelIndex];
    var maze = mazeGen.generateMaze(level.cols, level.rows, seed, level.gates);
    var chart = inkChart.createInkChart(maze.totalCells, maze.inkBudget);
    inkChart.recordVisitedCell(chart, maze.startIndex);
    state = {
      screen: 'playing',
      levelIndex: levelIndex,
      levelName: level.name,
      levelShortName: level.shortName,
      seed: seed >>> 0,
      maze: maze,
      chart: chart,
      stock: tools.createToolStock(level.rope, level.chalk),
      playerIndex: maze.startIndex,
      px: mazeGen.cellX(maze.cols, maze.startIndex),
      py: mazeGen.cellY(maze.cols, maze.startIndex),
      activeTimeMs: 0,
      frozen: false,
      paused: false,
      inkWarned: false,
      warningSecondShown: -1,
      result: null
    };
    tween = null;
    heldDirection = null;
    clockBaseMs = 0;
    clockStamp = performance.now();
    showScreen('playing');
    hud.showMessage('Your chart awaits. Every step costs ink.');
    hud.updateHud(state);
    return state;
  }

  function newRun(levelIndex, seed) {
    return resetRun(levelIndex, seed);
  }

  function showScreen(name) {
    var screens = ['menu-screen', 'game-screen'];
    for (var i = 0; i < screens.length; i++) {
      var node = document.getElementById(screens[i]);
      if (node) node.style.display = 'none';
    }
    var target = name === 'menu' ? 'menu-screen' : 'game-screen';
    var el = document.getElementById(target);
    if (el) el.style.display = 'block';
    var finish = document.getElementById('finish-panel');
    var empty = document.getElementById('ink-panel');
    if (finish) finish.style.display = (state && state.screen === 'finished') ? 'block' : 'none';
    if (empty) empty.style.display = (state && state.screen === 'outofink') ? 'block' : 'none';
  }

  function showMenu(seed) {
    state = state || {};
    state.screen = 'menu';
    state.seed = seed >>> 0;
    showScreen('menu');
    drawMenuPreviews(seed);
    var seedInput = document.getElementById('menu-seed');
    if (seedInput) seedInput.value = String(seed);
  }

  // Menu previews call the exact generator and budget gameplay uses, with
  // the exact seed shown in the menu: preview maze hash and ink always
  // match the run that starts from that level-seed pair.
  function drawMenuPreviews(seed) {
    for (var i = 0; i < LEVELS.length; i++) {
      var preview = document.getElementById('preview-' + i);
      if (!preview) continue;
      var level = LEVELS[i];
      var maze = mazeGen.generateMaze(level.cols, level.rows, seed, level.gates);
      var pctx = preview.getContext('2d');
      renderer.drawPreview(pctx, maze, preview.width, preview.height);
      var label = document.getElementById('preview-label-' + i);
      if (label) {
        label.textContent = level.name + ' — ' + level.cols + '×' + level.rows +
          ', ' + maze.gates.length + ' tide canals, ink ' + maze.inkBudget;
      }
    }
  }

  // Active run time only advances while playing and unpaused, so tide
  // phases are functions of active time and pause never shifts them.
  function currentActiveTimeMs() {
    if (!state) return 0;
    if (state.frozen || state.paused || state.screen !== 'playing') return state.activeTimeMs;
    return clockBaseMs + (performance.now() - clockStamp);
  }

  function syncElapsed() {
    if (state) state.activeTimeMs = currentActiveTimeMs();
  }

  function setPaused(paused) {
    if (!state || state.screen !== 'playing') return;
    syncElapsed();
    state.paused = paused;
    clockBaseMs = state.activeTimeMs;
    clockStamp = performance.now();
    hud.showMessage(paused ? 'Paused. Press P to resume.' : 'Your chart awaits. Every step costs ink.');
  }

  function passableBetween(fromIndex, toIndex) {
    var maze = state.maze;
    var fx = mazeGen.cellX(maze.cols, fromIndex);
    var fy = mazeGen.cellY(maze.cols, fromIndex);
    var tx = mazeGen.cellX(maze.cols, toIndex);
    var ty = mazeGen.cellY(maze.cols, toIndex);
    if (Math.abs(fx - tx) + Math.abs(fy - ty) !== 1) return { kind: 'far' };
    var neighbors = mazeGen.landNeighbors(maze, fromIndex);
    if (neighbors.indexOf(toIndex) !== -1) return { kind: 'land' };
    var gate = mazeGen.canalGateBetween(maze, fromIndex, toIndex);
    if (gate) {
      if (gate.bridged) return { kind: 'bridge', gate: gate };
      if (tideGates.isGateOpen(gate, state.activeTimeMs)) return { kind: 'canal-open', gate: gate };
      return { kind: 'canal-closed', gate: gate };
    }
    return { kind: 'wall' };
  }

  // One attempted move. Walls and shut canals cost nothing; a legal step
  // spends exactly one ink, records the new cell as visited, and can win
  // (exit) or lose (ink spent without reaching the exit).
  function tryMove(dx, dy) {
    if (!state || state.screen !== 'playing' || state.paused || tween) return false;
    syncElapsed();
    var maze = state.maze;
    var x = mazeGen.cellX(maze.cols, state.playerIndex);
    var y = mazeGen.cellY(maze.cols, state.playerIndex);
    var nx = x + dx, ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= maze.cols || ny >= maze.rows) {
      sound.playBump();
      hud.showMessage('Blocked. Find another passage.');
      return false;
    }
    var target = mazeGen.cellIndex(maze.cols, nx, ny);
    var verdict = passableBetween(state.playerIndex, target);
    if (verdict.kind === 'wall') {
      sound.playBump();
      hud.showMessage('Blocked. Find another passage.');
      return false;
    }
    if (verdict.kind === 'canal-closed') {
      sound.playBump();
      hud.showMessage('Gate shut — wait, detour, bridge or seal.');
      return false;
    }
    return commitStep(target, verdict);
  }

  function tryStep(dx, dy) {
    return tryMove(dx, dy);
  }

  function commitStep(target, verdict) {
    var from = state.playerIndex;
    if (!inkChart.spendInkForStep(state.chart, from, target)) {
      endOutOfInk();
      return false;
    }
    state.playerIndex = target;
    tween = {
      fromX: mazeGen.cellX(state.maze.cols, from),
      fromY: mazeGen.cellY(state.maze.cols, from),
      toX: mazeGen.cellX(state.maze.cols, target),
      toY: mazeGen.cellY(state.maze.cols, target),
      startedAt: performance.now()
    };
    if (verdict && (verdict.kind === 'canal-open' || verdict.kind === 'bridge')) sound.playSplash();
    else sound.playStep();
    hud.updateHud(state);
    if (target === state.maze.exitIndex) finishRun();
    else if (inkChart.isOutOfInk(state.chart)) endOutOfInk();
    else if (!state.inkWarned && state.chart.inkLeft <= 10) {
      state.inkWarned = true;
      hud.showMessage('Ink running low. Choose your route carefully.');
    }
    return true;
  }

  // Winning freezes the run: timer, steps, ink and score stop changing.
  function finishRun() {
    syncElapsed();
    state.screen = 'finished';
    state.frozen = true;
    var result = {
      won: true,
      activeTimeMs: Math.round(state.activeTimeMs),
      steps: state.chart.steps,
      visitedCount: inkChart.visitedCount(state.chart),
      totalCells: state.chart.totalCells,
      landDistance: state.maze.landDistance,
      chartedPercent: inkChart.chartedPercent(state.chart),
      inkLeft: state.chart.inkLeft,
      inkBudget: state.chart.inkBudget,
      levelShortName: state.levelShortName,
      seed: state.seed
    };
    result.score = inkChart.calculateScore(result);
    result.stars = inkChart.calculateStars(true, result.score);
    result.starTitle = inkChart.starTitle(result.stars);
    result.newPersonalBest = recordPersonalBest(result.score);
    state.result = result;
    hud.fillFinishPanel(result);
    hud.updateHud(state);
    showScreen('playing');
    hud.showMessage('Lighthouse reached! The tide kept its time. Your ink told the story.');
    sound.playBell();
  }

  function recordPersonalBest(score) {
    try {
      var key = 'tideline-best-' + state.levelIndex + '-' + state.seed;
      var previous = parseInt(window.localStorage.getItem(key) || '0', 10);
      if (score > previous) {
        window.localStorage.setItem(key, String(score));
        return previous > 0;
      }
    } catch (err) {
      return false;
    }
    return false;
  }

  function endOutOfInk() {
    state.screen = 'outofink';
    state.frozen = true;
    hud.updateHud(state);
    showScreen('playing');
    hud.showMessage('Your voyage ends here. Study your chart and choose a better route.');
    sound.playEmpty();
  }

  function useRopeTool() {
    if (!state || state.screen !== 'playing' || state.paused) return false;
    syncElapsed();
    var gate = mazeGen.gateAdjacentToCell(state.maze, state.playerIndex);
    if (!gate) {
      hud.showMessage('Move beside a canal to use this tool.');
      sound.playBump();
      return false;
    }
    if (gate.bridged) {
      hud.showMessage('Bridge built — crossing permanently open.');
      sound.playBump();
      return false;
    }
    if (state.stock.rope <= 0) {
      hud.showMessage('No rope bridges left.');
      sound.playBump();
      return false;
    }
    var saved = tools.computeBridgeStepsSaved(
      mazeGen, state.maze, state.playerIndex, gate, state.activeTimeMs, tideGates);
    if (tools.deployRopeBridge(state.stock, gate)) {
      // v4: remember the at-build route comparison for the route panel.
      var afterDist = mazeGen.bfsRouteDistances(state.maze, state.playerIndex,
        tools.passableGateIds(state.maze, state.activeTimeMs, tideGates))[state.maze.exitIndex];
      state.lastBridge = { gateId: gate.id, before: afterDist + saved, after: afterDist, saved: saved };
      if (saved > 0) hud.showMessage('Bridge built · ' + saved + ' steps saved.');
      else hud.showMessage('Bridge built — crossing permanently open.');
      sound.playRope();
      hud.updateHud(state);
      return true;
    }
    return false;
  }

  function useChalkTool() {
    if (!state || state.screen !== 'playing' || state.paused) return false;
    syncElapsed();
    var gate = mazeGen.gateAdjacentToCell(state.maze, state.playerIndex);
    if (!gate) {
      hud.showMessage('Move beside a canal to use this tool.');
      sound.playBump();
      return false;
    }
    if (state.stock.chalk <= 0) {
      hud.showMessage('No chalk seals left.');
      sound.playBump();
      return false;
    }
    if (tools.sealTideGate(state.stock, gate, state.activeTimeMs, tideGates)) {
      // The seal lasts exactly SEAL_MS (24s); the toggle countdown can
      // read 25 through ceiling, so report the seal duration itself.
      hud.showMessage('Chalk applied · ' + Math.round(tideGates.SEAL_MS / 1000) + 's of guaranteed passage.');
      sound.playChalk();
      hud.updateHud(state);
      return true;
    }
    hud.showMessage(gate.bridged ? 'Bridge already built. No chalk spent.' :
      'This seal is still active. No chalk spent.');
    sound.playBump();
    return false;
  }

  function onKeyDown(event) {
    var key = event.key.toLowerCase();
    if (state && state.screen === 'menu') {
      if (key === '1') newRun(0, readMenuSeed());
      if (key === '2') newRun(1, readMenuSeed());
      if (key === '3') newRun(2, readMenuSeed());
      if (key === 'r') showMenu(randomSeed());
      return;
    }
    var dirs = {
      arrowup: [0, -1], w: [0, -1],
      arrowdown: [0, 1], s: [0, 1],
      arrowleft: [-1, 0], a: [-1, 0],
      arrowright: [1, 0], d: [1, 0]
    };
    if (dirs[key]) {
      event.preventDefault();
      heldDirection = dirs[key];
      tryStep(dirs[key][0], dirs[key][1]);
    } else if (key === 't') useRopeTool();
    else if (key === 'c') useChalkTool();
    else if (key === 'p') setPaused(!state.paused);
    else if (key === 'm') hud.showMessage(sound.toggleMute() ? 'Sound off.' : 'Sound on.');
    else if (key === 'r' && state) newRun(state.levelIndex, randomSeed());
    else if (key === 'escape') showMenu(state ? state.seed : randomSeed());
  }

  function onKeyUp(event) {
    var key = event.key.toLowerCase();
    var dirs = { arrowup: 1, w: 1, arrowdown: 1, s: 1, arrowleft: 1, a: 1, arrowright: 1, d: 1 };
    if (dirs[key]) heldDirection = null;
  }

  function onCanvasClick(event) {
    if (!state || state.screen !== 'playing' || !lastView) return;
    var rect = canvas.getBoundingClientRect();
    var scaleX = canvas.width / rect.width;
    var scaleY = canvas.height / rect.height;
    var px = (event.clientX - rect.left) * scaleX;
    var py = (event.clientY - rect.top) * scaleY;
    var cx = Math.floor((px - lastView.originX) / lastView.cell);
    var cy = Math.floor((py - lastView.originY) / lastView.cell);
    if (cx < 0 || cy < 0 || cx >= state.maze.cols || cy >= state.maze.rows) return;
    var target = mazeGen.cellIndex(state.maze.cols, cx, cy);
    var x = mazeGen.cellX(state.maze.cols, state.playerIndex);
    var y = mazeGen.cellY(state.maze.cols, state.playerIndex);
    var dx = cx - x, dy = cy - y;
    if (Math.abs(dx) + Math.abs(dy) === 1) {
      var verdict = passableBetween(state.playerIndex, target);
      if (verdict.kind === 'canal-closed' && state.stock.rope > 0) {
        useRopeTool();
        tryStep(dx, dy);
      } else {
        tryStep(dx, dy);
      }
    } else if (target === state.playerIndex) {
      useChalkTool();
    } else {
      hud.showMessage('Move: WASD / Arrows · Rope: T · Chalk: C · Menu: Esc');
    }
  }

  function readMenuSeed() {
    var input = document.getElementById('menu-seed');
    var value = input ? parseInt(input.value, 10) : NaN;
    return isNaN(value) ? randomSeed() : (value >>> 0);
  }

  function bindButtons() {
    function on(id, handler) {
      var node = document.getElementById(id);
      if (node) node.addEventListener('click', handler);
    }
    on('btn-rope', useRopeTool);
    on('btn-chalk', useChalkTool);
    on('btn-retry-seed', function () { newRun(state.levelIndex, state.seed); });
    on('btn-retry-new', function () { newRun(state.levelIndex, randomSeed()); });
    on('btn-ink-retry-seed', function () { newRun(state.levelIndex, state.seed); });
    on('btn-ink-retry-new', function () { newRun(state.levelIndex, randomSeed()); });
    on('btn-ink-menu', function () { showMenu(state.seed); });
    on('btn-next-level', function () {
      var next = Math.min(LEVELS.length - 1, state.levelIndex + 1);
      newRun(next, randomSeed());
    });
    on('btn-menu', function () { showMenu(state.seed); });
    on('btn-random-seed', function () { showMenu(randomSeed()); });
    for (var i = 0; i < LEVELS.length; i++) {
      (function (levelIndex) {
        on('btn-level-' + levelIndex, function () { newRun(levelIndex, readMenuSeed()); });
      })(i);
    }
  }

  // Screenshot driver: plays one real, sequential run through the same
  // tryMove and tool handlers a human uses. A BFS solver replans one
  // step at a time toward a list of waypoints (dead-end detours, a rope
  // bridge, a chalk seal, a shut canal, then the lighthouse), waiting
  // in real active time when a tide moment is needed. Nothing is inked,
  // teleported or timed artificially; every capture satisfies
  // visited.size <= steps + 1 by construction.
  var demo = null;

  function demoSnapshot(frameName) {
    syncElapsed();
    return {
      ready: true,
      frame: frameName,
      seed: state.seed,
      levelIndex: state.levelIndex,
      steps: state.chart.steps,
      visited: inkChart.visitedCount(state.chart),
      chartedPercent: inkChart.chartedPercent(state.chart),
      inkLeft: state.chart.inkLeft,
      inkBudget: state.chart.inkBudget,
      activeTimeMs: Math.round(state.activeTimeMs),
      playerIndex: state.playerIndex,
      rope: state.stock.rope,
      chalk: state.stock.chalk,
      bridgesBuilt: state.stock.bridgesBuilt,
      sealsUsed: state.stock.sealsUsed,
      invariantsHold: inkChart.validateChartInvariants(state.chart, state.maze.startIndex),
      message: (document.getElementById('message-line') || {}).textContent || '',
      score: state.result ? state.result.score : null,
      stars: state.result ? state.result.stars : null,
      gates: state.maze.gates.map(function (gate) {
        var gateState = tideGates.getGateState(gate, state.activeTimeMs);
        return {
          id: gate.id, a: gate.a, b: gate.b, bridged: gate.bridged,
          sealed: gateState.sealed, passable: gateState.passable
        };
      })
    };
  }

  function demoMarkReady(frameName) {
    var snapshot = demoSnapshot(frameName);
    window.__TIDELINE_SHOT__ = snapshot;
    window.__TIDELINE_SHOTS__ = window.__TIDELINE_SHOTS__ || {};
    window.__TIDELINE_SHOTS__[frameName] = snapshot;
    document.title = 'SHOTREADY ' + frameName;
  }

  // In single-run capture mode the run pauses at each frame until the
  // capture script has taken the screenshot and resumes it, so cover,
  // tide and finish all come from one continuous run.
  function demoPauseForShot(frameName, message) {
    setPaused(true);
    hud.showMessage(message);
    demoMarkReady(frameName);
    demo.awaitingResume = frameName;
  }

  function demoCheckResume(nextPhase) {
    if (window.__TIDELINE_RESUME__ === demo.awaitingResume) {
      window.__TIDELINE_RESUME__ = null;
      demo.awaitingResume = null;
      setPaused(false);
      demo.phase = nextPhase;
      return true;
    }
    return false;
  }

  // Stable routing for the demo: land plus bridged/sealed canals only.
  // Chasing naturally-open gates as they toggle would backtrack and
  // waste ink; the planned legs are computed on exactly these edges.
  function demoPassableIds() {
    var ids = {};
    for (var i = 0; i < state.maze.gates.length; i++) {
      var gate = state.maze.gates[i];
      if (gate.bridged || tideGates.isGateSealed(gate, state.activeTimeMs)) ids[gate.id] = true;
    }
    return ids;
  }

  function demoStepToward(targetIndex) {
    var path = mazeGen.bfsRoutePath(state.maze, state.playerIndex, targetIndex, demoPassableIds());
    if (!path || path.length < 2) return 'arrived';
    var next = path[1];
    var dx = mazeGen.cellX(state.maze.cols, next) - mazeGen.cellX(state.maze.cols, state.playerIndex);
    var dy = mazeGen.cellY(state.maze.cols, next) - mazeGen.cellY(state.maze.cols, state.playerIndex);
    return tryMove(dx, dy) ? 'moved' : 'blocked';
  }

  function demoOtherSide(gate) {
    return state.playerIndex === gate.a ? gate.b : gate.a;
  }

  // Plans the cheapest honest showcase route: a bridge whose steps-saved
  // is positive at every shut-and-mixed tide moment, then a seal and a
  // shut-canal decision, minimizing total steps so the run finishes
  // inside the ink budget. Two cheap dead-end detours ride along.
  function planDemoRoute(maze) {
    function dist(from, ids) { return mazeGen.bfsRouteDistances(maze, from, ids || {}); }
    function othersMixed(gate, t) {
      var open = false, shut = false;
      for (var i = 0; i < maze.gates.length; i++) {
        var g = maze.gates[i];
        if (g.id === gate.id) continue;
        if (tideGates.isGateOpen(g, t)) open = true; else shut = true;
      }
      return open && shut;
    }
    function savedMin(gate, bank) {
      var min = Infinity;
      for (var t = 0; t < 24000; t += 250) {
        if (tideGates.isGateOpen(gate, t) || !othersMixed(gate, t)) continue;
        var saved = tools.computeBridgeStepsSaved(mazeGen, maze, bank, gate, t, tideGates);
        if (saved < min) min = saved;
      }
      return min;
    }
    var best = null;
    for (var bi = 0; bi < maze.gates.length; bi++) {
      var bg = maze.gates[bi];
      var banks = [bg.a, bg.b];
      for (var bj = 0; bj < banks.length; bj++) {
        var bb = banks[bj];
        if (savedMin(bg, bb) <= 0) continue;
        var bo = bb === bg.a ? bg.b : bg.a;
        var rest = maze.gates.filter(function (g) { return g.id !== bg.id; });
        for (var si = 0; si < rest.length; si++) {
          var sg = rest[si];
          var sbanks = [sg.a, sg.b];
          for (var sj = 0; sj < sbanks.length; sj++) {
            var sb = sbanks[sj];
            var so = sb === sg.a ? sg.b : sg.a;
            var hg = rest.filter(function (g) { return g.id !== sg.id; })[0];
            var hbanks = [hg.a, hg.b];
            for (var hj = 0; hj < hbanks.length; hj++) {
              var hb = hbanks[hj];
              var idsBS = {};
              idsBS[bg.id] = true; idsBS[sg.id] = true;
              var idsB = {};
              idsB[bg.id] = true;
              var total = dist(maze.startIndex)[bb] + 1 +
                dist(bo, idsB)[sb] + 1 +
                dist(so, idsBS)[hb] +
                dist(hb, idsBS)[maze.exitIndex];
              if (!best || total < best.total) {
                best = {
                  bridgeGate: bg, bridgeBank: bb, bridgeOther: bo,
                  sealGate: sg, sealBank: sb, sealOther: so,
                  shutGate: hg, shutBank: hb, total: total
                };
              }
            }
          }
        }
      }
    }
    // Sequential greedy detours: each dead end is priced on the actual
    // leg it interrupts (current -> dead end -> bridge bank), and the
    // pair is dropped back if the whole route would starve the finish.
    function sequentialExtra(chosen) {
      var extra = 0;
      var current = maze.startIndex;
      for (var i = 0; i < chosen.length; i++) {
        extra += dist(current)[chosen[i]] + dist(chosen[i])[best.bridgeBank] - dist(current)[best.bridgeBank];
        current = chosen[i];
      }
      return extra;
    }
    var chosenDetours = [];
    var cursor = maze.startIndex;
    for (var pick = 0; pick < 2; pick++) {
      var bestPick = null;
      for (var di = 0; di < maze.deadEnds.length; di++) {
        var de = maze.deadEnds[di];
        if (de === best.bridgeBank || chosenDetours.indexOf(de) !== -1) continue;
        var extra = dist(cursor)[de] + dist(de)[best.bridgeBank] - dist(cursor)[best.bridgeBank];
        if (!bestPick || extra < bestPick.extra) bestPick = { de: de, extra: extra };
      }
      if (!bestPick || bestPick.extra > 10) break;
      chosenDetours.push(bestPick.de);
      cursor = bestPick.de;
    }
    while (chosenDetours.length > 0 &&
        best.total + sequentialExtra(chosenDetours) > maze.inkBudget - 6) {
      chosenDetours.pop();
    }
    best.detours = chosenDetours;
    best.detourExtra = sequentialExtra(chosenDetours);
    return best;
  }

  function startDemoRun(stopFrame) {
    resetRun(1, 1207);
    var plan = planDemoRoute(state.maze);
    demo = {
      stopFrame: stopFrame,
      phase: 'detour',
      plan: plan,
      detours: plan.detours,
      detourIndex: 0,
      bridgeGate: plan.bridgeGate,
      sealGate: plan.sealGate,
      shutGate: plan.shutGate,
      bridgeWaitStart: 0,
      finishWaitStarted: 0,
      timer: null
    };
    demo.timer = setInterval(demoTick, 140);
  }

  function demoTick() {
    if (!demo || !state) return;
    if (tween) return;
    syncElapsed();
    if (state.screen === 'finished') {
      if (demo.stopFrame === 'finish' || demo.stopFrame === 'all') {
        if (!demo.finishWaitStarted) demo.finishWaitStarted = performance.now();
        if (performance.now() - demo.finishWaitStarted > 1900) {
          clearInterval(demo.timer);
          demoMarkReady('finish');
        }
      }
      return;
    }
    if (state.screen !== 'playing') { clearInterval(demo.timer); return; }

    if (demo.phase === 'detour') {
      if (demo.detourIndex >= demo.detours.length) { demo.phase = 'to-bridge'; return; }
      var target = demo.detours[demo.detourIndex];
      if (state.playerIndex === target) { demo.detourIndex++; return; }
      if (demoStepToward(target) === 'blocked') demo.detourIndex++;
      return;
    }
    // Ink guard: never let showcase detours starve the finish. The
    // remaining need counts the planned bridge and seal as available.
    if (demo.phase !== 'to-exit' && demo.stopFrame !== 'cover') {
      var needIds = demoPassableIds();
      needIds[demo.plan.bridgeGate.id] = true;
      needIds[demo.plan.sealGate.id] = true;
      var needed = mazeGen.bfsRouteDistances(state.maze, state.playerIndex, needIds)[state.maze.exitIndex];
      if (state.chart.inkLeft < needed) { demo.phase = 'to-exit'; return; }
    }
    if (demo.phase === 'to-bridge') {
      if (state.playerIndex === demo.plan.bridgeBank) {
        demo.phase = 'bridge-wait';
        demo.bridgeWaitStart = state.activeTimeMs;
        return;
      }
      demoStepToward(demo.plan.bridgeBank);
      return;
    }
    if (demo.phase === 'bridge-wait') {
      // Bridge at a moment that proves the tool: this canal shut, the
      // other canals one open and one shut, and a positive BFS saving.
      if (tideGates.isGateOpen(demo.bridgeGate, state.activeTimeMs)) return;
      var othersOpen = false, othersShut = false;
      for (var gi = 0; gi < state.maze.gates.length; gi++) {
        var other = state.maze.gates[gi];
        if (other.id === demo.bridgeGate.id || other.bridged) continue;
        if (tideGates.isGateOpen(other, state.activeTimeMs)) othersOpen = true;
        else othersShut = true;
      }
      if (!othersOpen || !othersShut) return;
      var savedNow = tools.computeBridgeStepsSaved(
        mazeGen, state.maze, state.playerIndex, demo.bridgeGate, state.activeTimeMs, tideGates);
      // The planned bank guarantees a positive saving at these moments;
      // after two full cycles, bridge regardless rather than stall.
      if (savedNow <= 0 && state.activeTimeMs - demo.bridgeWaitStart < 48000) return;
      useRopeTool();
      if (demo.stopFrame === 'cover') {
        var bridgeMessage = document.getElementById('message-line').textContent;
        clearInterval(demo.timer);
        setPaused(true);
        hud.showMessage(bridgeMessage);
        demoMarkReady('cover');
        return;
      }
      if (demo.stopFrame === 'all') {
        var allBridgeMessage = document.getElementById('message-line').textContent;
        demoPauseForShot('cover', allBridgeMessage);
        demo.phase = 'cover-resume';
        return;
      }
      demo.phase = 'cross-bridge';
      return;
    }
    if (demo.phase === 'cross-bridge') {
      if (state.playerIndex === demo.plan.bridgeOther) { demo.phase = 'to-seal'; return; }
      demoStepToward(demo.plan.bridgeOther);
      return;
    }
    if (demo.phase === 'to-seal') {
      if (state.playerIndex === demo.plan.sealBank) {
        useChalkTool();
        demo.phase = 'cross-seal';
        return;
      }
      demoStepToward(demo.plan.sealBank);
      return;
    }
    if (demo.phase === 'cross-seal') {
      if (state.playerIndex === demo.plan.sealOther) { demo.phase = 'to-shut'; return; }
      demoStepToward(demo.plan.sealOther);
      return;
    }
    if (demo.phase === 'to-shut') {
      if (state.playerIndex === demo.plan.shutBank) { demo.phase = 'shut-wait'; return; }
      demoStepToward(demo.plan.shutBank);
      return;
    }
    if (demo.phase === 'shut-wait') {
      if (tideGates.isGateOpen(demo.shutGate, state.activeTimeMs)) return;
      var acrossShut = demoOtherSide(demo.shutGate);
      var dx = mazeGen.cellX(state.maze.cols, acrossShut) - mazeGen.cellX(state.maze.cols, state.playerIndex);
      var dy = mazeGen.cellY(state.maze.cols, acrossShut) - mazeGen.cellY(state.maze.cols, state.playerIndex);
      tryMove(dx, dy);
      if (demo.stopFrame === 'tide') {
        clearInterval(demo.timer);
        setPaused(true);
        hud.showMessage('Gate shut — wait, detour, bridge or seal.');
        demoMarkReady('tide');
        return;
      }
      if (demo.stopFrame === 'all') {
        demoPauseForShot('tide', 'Gate shut — wait, detour, bridge or seal.');
        demo.phase = 'tide-resume';
        return;
      }
      demo.phase = 'to-exit';
      return;
    }
    if (demo.phase === 'cover-resume') {
      demoCheckResume('cross-bridge');
      return;
    }
    if (demo.phase === 'tide-resume') {
      demoCheckResume('to-exit');
      return;
    }
    if (demo.phase === 'to-exit') {
      demoStepToward(state.maze.exitIndex);
    }
  }

  function stageCoverShot() { startDemoRun('cover'); }
  function stageTideShot() { startDemoRun('tide'); }
  function stageFinishShot() { startDemoRun('finish'); }

  function runSelftest() {
    var lines = [];
    var failures = 0;
    function check(name, ok) {
      lines.push((ok ? 'PASS ' : 'FAIL ') + name);
      if (!ok) failures++;
    }
    var seeds = [1, 7, 42, 1207, 99991];
    for (var s = 0; s < seeds.length; s++) {
      for (var l = 0; l < LEVELS.length; l++) {
        var level = LEVELS[l];
        var maze = mazeGen.generateMaze(level.cols, level.rows, seeds[s], level.gates);
        check('land-connected L' + l + ' seed ' + seeds[s], maze.landConnected && maze.landPath.length > 1);
        check('ink-budget-covers-path L' + l + ' seed ' + seeds[s], maze.inkBudget > maze.landPath.length - 1);
      }
    }
    var chart = inkChart.createInkChart(100, 50);
    inkChart.recordVisitedCell(chart, 0);
    var spent = inkChart.spendInkForStep(chart, 0, 1);
    var noSpend = inkChart.spendInkForStep(chart, 1, 1);
    check('ink spends only on cell change', spent === true && noSpend === false && chart.inkLeft === 49);
    check('charted percent unique cells', inkChart.chartedPercent(chart) === 2);
    check('visited invariants hold', inkChart.validateChartInvariants(chart, 0) === true);
    var gate = { offsetMs: 0, sealedUntilMs: -1, bridged: false };
    check('gate cycle opens and shuts', tideGates.isGateOpen(gate, 11999) === true && tideGates.isGateOpen(gate, 12000) === false);
    tideGates.sealGateWithChalk(gate, 12000);
    check('chalk seal holds gate open', tideGates.isGateOpen(gate, 13000) === true);
    check('stars boundaries', inkChart.calculateStars(true, 1199) === 1 &&
      inkChart.calculateStars(true, 1200) === 2 &&
      inkChart.calculateStars(true, 1499) === 2 &&
      inkChart.calculateStars(true, 1500) === 3 &&
      inkChart.calculateStars(false, 2000) === 0);
    // SL08: a finished run is frozen — moves and tools change nothing.
    resetRun(1, 1207);
    state.playerIndex = state.maze.exitIndex;
    inkChart.recordVisitedCell(state.chart, state.maze.exitIndex);
    state.chart.steps = 1;
    state.chart.inkLeft = state.chart.initialInk - 1;
    finishRun();
    var frozenSteps = state.chart.steps;
    var frozenInk = state.chart.inkLeft;
    var frozenScore = state.result.score;
    var movedAfterWin = tryMove(1, 0);
    var ropeAfterWin = useRopeTool();
    check('SL08 finished run stays frozen', movedAfterWin === false && ropeAfterWin === false &&
      state.chart.steps === frozenSteps && state.chart.inkLeft === frozenInk &&
      state.result.score === frozenScore);
    var node = document.getElementById('selftest');
    if (node) {
      node.style.display = 'block';
      node.textContent = 'TIDELINE selftest: ' + (failures === 0 ? 'ALL PASS' : failures + ' FAILURES') + '\n' + lines.join('\n');
    }
    document.title = failures === 0 ? 'TIDELINE selftest PASS' : 'TIDELINE selftest FAIL';
  }

  // Three seconds before an adjacent open gate shuts, warn the player.
  function showTideWarning() {
    var gate = mazeGen.gateAdjacentToCell(state.maze, state.playerIndex);
    if (!gate) { state.warningSecondShown = -1; return; }
    var gateState = tideGates.getGateState(gate, state.activeTimeMs);
    if (!gateState.warning) { state.warningSecondShown = -1; return; }
    var seconds = tideGates.secondsUntilToggle(gate, state.activeTimeMs);
    if (seconds !== state.warningSecondShown) {
      state.warningSecondShown = seconds;
      hud.showMessage('Tide turning — gate shuts in ' + seconds + 's.');
    }
  }

  function frame(nowMs) {
    if (state && (state.screen === 'playing' || state.screen === 'finished' || state.screen === 'outofink')) {
      if (state.screen === 'playing' && !state.frozen && !state.paused) {
        syncElapsed();
        hud.updateHud(state);
        showTideWarning();
      }
      if (tween) {
        var t = Math.min(1, (nowMs - tween.startedAt) / STEP_TWEEN_MS);
        state.px = tween.fromX + (tween.toX - tween.fromX) * t;
        state.py = tween.fromY + (tween.toY - tween.fromY) * t;
        if (t >= 1) {
          tween = null;
          if (heldDirection && state.screen === 'playing') tryStep(heldDirection[0], heldDirection[1]);
        }
      }
      lastView = renderer.drawMazeScene(ctx, state, canvas.width, canvas.height, nowMs);
    }
    requestAnimationFrame(frame);
  }

  function init() {
    canvas = document.getElementById('maze-canvas');
    ctx = canvas.getContext('2d');
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keyup', onKeyUp);
    canvas.addEventListener('click', onCanvasClick);
    bindButtons();
    var params = new URLSearchParams(window.location.search);
    var shot = params.get('shot');
    if (shot === 'cover') stageCoverShot();
    else if (shot === 'tide') stageTideShot();
    else if (shot === 'finish') stageFinishShot();
    else if (shot === 'all') startDemoRun('all');
    else if (shot === 'levels') {
      showMenu(1207);
      window.__TIDELINE_SHOT__ = {
        ready: true,
        frame: 'levels',
        seed: 1207,
        previews: LEVELS.map(function (level) {
          var previewMaze = mazeGen.generateMaze(level.cols, level.rows, 1207, level.gates);
          return {
            name: level.name,
            inkBudget: previewMaze.inkBudget,
            landDistance: previewMaze.landDistance,
            hash: mazeGen.mazeHash(previewMaze)
          };
        })
      };
      document.title = 'SHOTREADY levels';
    }
    else if (params.get('seed')) newRun(1, parseInt(params.get('seed'), 10) >>> 0);
    else showMenu(1207);
    if (params.get('selftest') === '1') runSelftest();
    window.__TIDELINE__ = {
      getState: function () { return state; },
      getDemo: function () {
        if (!demo) return null;
        return {
          phase: demo.phase,
          detourIndex: demo.detourIndex,
          playerIndex: state ? state.playerIndex : -1,
          steps: state ? state.chart.steps : -1,
          activeTimeMs: state ? Math.round(state.activeTimeMs) : -1,
          screen: state ? state.screen : 'none'
        };
      },
      tryMove: tryMove,
      resetRun: resetRun,
      finishRun: finishRun,
      LEVELS: LEVELS
    };
    requestAnimationFrame(frame);
  }

  document.addEventListener('DOMContentLoaded', init);
})();
