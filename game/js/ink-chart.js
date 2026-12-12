// TIDELINE ink chart: the sketch maze is always visible; ink is the layer
// of progress on top of it. One visited set is the single source for the
// HUD, the ink rendering and the score: a cell enters it only when the
// player actually steps onto it (the start cell at run start), so
// visited.size <= steps + 1 holds after every move. CHARTED % counts
// unique visited cells over the level's fixed cell count, and ink is
// spent only on a legal cell change.
(function (root) {
  'use strict';

  function createInkChart(totalCells, inkBudget) {
    return {
      totalCells: totalCells,
      inkBudget: inkBudget,
      initialInk: inkBudget,
      inkLeft: inkBudget,
      inked: {},
      inkedCount: 0,
      visitedOrder: [],
      trailOrder: [],
      steps: 0
    };
  }

  // The only way a cell becomes charted. Returns true when the cell is
  // newly visited; revisits change nothing and never raise CHARTED %.
  // The first recorded cell also seeds the walked trail.
  function recordVisitedCell(chart, cellIndex) {
    if (chart.trailOrder.length === 0) chart.trailOrder.push(cellIndex);
    if (!chart.inked[cellIndex]) {
      chart.inked[cellIndex] = true;
      chart.inkedCount++;
      chart.visitedOrder.push(cellIndex);
      return true;
    }
    return false;
  }

  function inkCell(chart, cellIndex) {
    return recordVisitedCell(chart, cellIndex);
  }

  function isCellInked(chart, cellIndex) {
    return chart.inked[cellIndex] === true;
  }

  function visitedCount(chart) {
    return chart.inkedCount;
  }

  // floor(100 * visited.size / (width * height)); totalCells is w*h.
  function chartedPercent(chart) {
    if (chart.totalCells <= 0) return 0;
    return Math.floor((100 * chart.inkedCount) / chart.totalCells);
  }

  function spendInkForStep(chart, fromIndex, toIndex) {
    if (fromIndex === toIndex) return false;
    if (chart.inkLeft <= 0) return false;
    chart.inkLeft--;
    chart.steps++;
    // The trail follows every walked step, revisits included, so the
    // polyline always connects neighbouring cells in walk order.
    chart.trailOrder.push(toIndex);
    recordVisitedCell(chart, toIndex);
    return true;
  }

  function isOutOfInk(chart) {
    return chart.inkLeft <= 0;
  }

  // Invariants that must hold after every move of an honest run.
  function validateChartInvariants(chart, startCell) {
    if (chart.inkedCount > chart.steps + 1) return false;
    if (startCell !== undefined && !chart.inked[startCell]) return false;
    if (chart.visitedOrder.length !== chart.inkedCount) return false;
    if (chart.inkLeft !== chart.initialInk - chart.steps) return false;
    if (chart.inkLeft < 0) return false;
    return true;
  }

  // Score for honest charting: coverage, mapping, efficiency, ink and
  // speed, each floored. N = total cells, C = unique visited cells,
  // D = shortest land path at start, M = legal steps, B = initial ink,
  // I = ink left, T = active time in milliseconds.
  function calculateScoreBreakdown(result) {
    var n = Math.max(1, result.totalCells);
    var c = result.visitedCount;
    var d = result.landDistance;
    var m = result.steps;
    var b = Math.max(1, result.inkBudget);
    var i = result.inkLeft;
    var t = result.activeTimeMs;
    var coverage = Math.floor((200 * c) / n);
    var mapping = Math.floor(400 * Math.min(1, c / (d + 1)));
    var efficiency = Math.floor(600 * Math.min(1, d / Math.max(1, m)));
    var ink = Math.floor((400 * i) / b);
    var speed = Math.floor(400 * Math.min(1, (1500 * d) / Math.max(1, t)));
    return {
      coverage: coverage,
      mapping: mapping,
      efficiency: efficiency,
      ink: ink,
      speed: speed,
      score: coverage + mapping + efficiency + ink + speed
    };
  }

  function calculateScore(result) {
    return calculateScoreBreakdown(result).score;
  }

  function calculateStars(won, score) {
    if (!won) return 0;
    if (score >= 1500) return 3;
    if (score >= 1200) return 2;
    return 1;
  }

  function starTitle(stars) {
    if (stars === 3) return 'Master Cartographer';
    if (stars === 2) return 'Surveyor';
    if (stars === 1) return 'Navigator';
    return '';
  }

  var api = {
    createInkChart: createInkChart,
    recordVisitedCell: recordVisitedCell,
    inkCell: inkCell,
    isCellInked: isCellInked,
    visitedCount: visitedCount,
    chartedPercent: chartedPercent,
    spendInkForStep: spendInkForStep,
    isOutOfInk: isOutOfInk,
    validateChartInvariants: validateChartInvariants,
    calculateScore: calculateScore,
    calculateScoreBreakdown: calculateScoreBreakdown,
    calculateStars: calculateStars,
    starsFor: calculateStars,
    starTitle: starTitle,
    computeScore: calculateScore,
    computeStars: calculateStars
  };

  root.TL = root.TL || {};
  root.TL.inkChart = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
