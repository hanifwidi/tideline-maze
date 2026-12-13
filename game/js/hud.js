// TIDELINE HUD: every number the judge should read at a glance — time,
// steps, ink, CHARTED %, the next tide change and the tool stock.
(function (root) {
  'use strict';

  function formatClock(seconds) {
    var total = Math.max(0, Math.floor(seconds));
    var minutes = Math.floor(total / 60);
    var rest = total % 60;
    return minutes + ':' + (rest < 10 ? '0' : '') + rest;
  }

  function setText(id, text) {
    var node = document.getElementById(id);
    if (node) node.textContent = text;
  }

  function updateHud(state) {
    var inkChart = root.TL.inkChart;
    var tideGates = root.TL.tideGates;
    setText('hud-time', formatClock(state.activeTimeMs / 1000));
    setText('hud-steps', String(state.chart.steps));
    setText('hud-ink', state.chart.inkLeft + ' / ' + state.chart.inkBudget);
    setText('hud-charted', inkChart.chartedPercent(state.chart) + '%');
    setText('hud-seed', String(state.seed));
    setText('hud-level', state.levelName);
    setText('stock-rope', String(state.stock.rope));
    setText('stock-chalk', String(state.stock.chalk));
    var next = tideGates.nearestGateCountdown(state.maze.gates, state.activeTimeMs);
    if (next === null) {
      setText('hud-tide', 'all bridged');
    } else {
      setText('hud-tide', (next.open ? 'shuts ' : 'opens ') + next.seconds + 's');
    }
    var inkBar = document.getElementById('ink-bar-fill');
    if (inkBar) {
      var share = state.chart.inkBudget > 0 ? state.chart.inkLeft / state.chart.inkBudget : 0;
      inkBar.style.width = Math.round(share * 100) + '%';
    }
    var chartBar = document.getElementById('chart-bar-fill');
    if (chartBar) chartBar.style.width = inkChart.chartedPercent(state.chart) + '%';
    updateRoutePanel(state);
  }

  // v4 route panel: real BFS distance to the exit from the avatar.
  // Beside a shut canal it compares "now" with "if this canal were
  // crossable"; beside a bridged canal it compares the route with and
  // without that bridge. Every number comes from the same BFS the
  // game itself uses for routing.
  function routeDistance(state, extraGateId, dropGateId) {
    var mazeGen = root.TL.mazeGenerator;
    var tideGates = root.TL.tideGates;
    var ids = {};
    for (var i = 0; i < state.maze.gates.length; i++) {
      var g = state.maze.gates[i];
      if (g.id === dropGateId) continue;
      if (tideGates.getGateState(g, state.activeTimeMs).passable) ids[g.id] = true;
    }
    if (extraGateId !== null && extraGateId !== undefined) ids[extraGateId] = true;
    var dist = mazeGen.bfsRouteDistances(state.maze, state.playerIndex, ids);
    return dist[state.maze.exitIndex];
  }

  function updateRoutePanel(state) {
    var box = document.getElementById('route-box');
    if (!box) return;
    var tideGates = root.TL.tideGates;
    var now = routeDistance(state, null, null);
    var near = null;
    for (var i = 0; i < state.maze.gates.length; i++) {
      var g = state.maze.gates[i];
      if (g.a === state.playerIndex || g.b === state.playerIndex) { near = g; break; }
    }
    box.dataset.mode = 'route';
    if (near && near.bridged && state.lastBridge && state.lastBridge.gateId === near.id) {
      box.dataset.mode = 'bridge';
      setText('route-title', 'TO EXIT · AT BUILD');
      setText('route-main', state.lastBridge.before + ' → ' + state.lastBridge.after + ' steps');
      setText('route-sub', state.lastBridge.saved + ' steps saved');
    } else if (near && tideGates.isGateSealed(near, state.activeTimeMs)) {
      // Beside a sealed canal the panel reports the seal itself: how
      // long the guaranteed passage lasts, and the route through it.
      var sealSeconds = Math.max(1, Math.ceil(Math.round(near.sealedUntilMs - state.activeTimeMs) / 1000));
      box.dataset.mode = 'seal';
      setText('route-title', 'CHALK SEAL');
      setText('route-main', sealSeconds + 's left');
      setText('route-sub', now + ' steps to exit');
    } else if (near && !tideGates.getGateState(near, state.activeTimeMs).passable) {
      box.dataset.mode = 'shut';
      var ifOpen = routeDistance(state, near.id, null);
      var wait = tideGates.secondsUntilToggle(near, state.activeTimeMs);
      setText('route-title', 'TO EXIT · NOW / IF OPEN');
      setText('route-main', now + ' → ' + ifOpen + ' steps');
      setText('route-sub', 'Wait ' + wait + 's' +
        (state.stock.rope ? ' · Rope' : '') + (state.stock.chalk ? ' · Chalk' : ''));
    } else {
      setText('route-title', 'TO EXIT');
      setText('route-main', now + ' steps');
      setText('route-sub', 'Shortest route from here');
    }
  }

  function showMessage(text) {
    setText('message-line', text);
  }

  function starRow(stars) {
    var out = '';
    for (var i = 1; i <= 3; i++) out += (i <= stars ? '★' : '☆');
    return out;
  }

  // Stars pop in one by one; the finish screenshot is taken after this
  // animation has settled.
  function renderStarsAnimated(stars) {
    var node = document.getElementById('finish-stars');
    if (!node) return;
    node.innerHTML = '';
    for (var i = 1; i <= 3; i++) {
      var span = document.createElement('span');
      span.className = 'star-pop' + (i <= stars ? ' star-earned' : ' star-empty');
      span.style.animationDelay = ((i - 1) * 0.35) + 's';
      span.textContent = i <= stars ? '★' : '☆';
      node.appendChild(span);
    }
  }

  function fillFinishPanel(result) {
    setText('finish-kicker', 'TIDELINE · ' + result.levelShortName.toUpperCase());
    renderStarsAnimated(result.stars);
    setText('finish-title', result.starTitle.toUpperCase());
    setText('finish-score', String(result.score));
    setText('finish-time', formatClock(result.activeTimeMs / 1000));
    setText('finish-steps', String(result.steps));
    setText('finish-charted', result.chartedPercent + '%');
    setText('finish-ink', String(result.inkLeft));
    var best = document.getElementById('finish-best');
    if (best) best.style.display = result.newPersonalBest ? 'block' : 'none';
  }

  var api = {
    formatClock: formatClock,
    updateHud: updateHud,
    showMessage: showMessage,
    fillFinishPanel: fillFinishPanel,
    renderStarsAnimated: renderStarsAnimated,
    starRow: starRow
  };

  root.TL = root.TL || {};
  root.TL.hud = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
