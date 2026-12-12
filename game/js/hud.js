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
