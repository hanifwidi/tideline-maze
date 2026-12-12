// TIDELINE tools: rope builds a permanent bridge across one canal at its
// anchor posts; chalk seals one tide gate open for a full cycle. Both tools
// change the route, and the run stays winnable after both run out.
(function (root) {
  'use strict';

  function createToolStock(ropeCount, chalkCount) {
    return {
      rope: ropeCount,
      chalk: chalkCount,
      bridgesBuilt: 0,
      sealsUsed: 0
    };
  }

  function canDeployRopeBridge(stock, gate) {
    return stock.rope > 0 && gate !== null && gate !== undefined && !gate.bridged;
  }

  // A valid bridge spends exactly one rope; an invalid target (no gate,
  // already bridged, empty stock) spends nothing. Stock never goes
  // negative, and deploying never moves the player.
  function deployRopeBridge(stock, gate) {
    if (!canDeployRopeBridge(stock, gate)) return false;
    gate.bridged = true;
    stock.rope--;
    stock.bridgesBuilt++;
    return true;
  }

  function canSealTideGate(stock, gate, activeTimeMs, tideGates) {
    if (stock.chalk <= 0 || gate === null || gate === undefined || gate.bridged) return false;
    return !tideGates.isGateSealed(gate, activeTimeMs);
  }

  function sealTideGate(stock, gate, activeTimeMs, tideGates) {
    if (!canSealTideGate(stock, gate, activeTimeMs, tideGates)) return false;
    tideGates.sealGateWithChalk(gate, activeTimeMs);
    stock.chalk--;
    stock.sealsUsed++;
    return true;
  }

  // Gate ids passable right now: bridged, chalk-sealed, or naturally open.
  function passableGateIds(maze, activeTimeMs, tideGates) {
    var ids = {};
    for (var i = 0; i < maze.gates.length; i++) {
      var gate = maze.gates[i];
      if (tideGates.isGateOpen(gate, activeTimeMs)) ids[gate.id] = true;
    }
    return ids;
  }

  // Steps the new bridge saves on the player's best route to the exit:
  // BFS distance with the currently passable canals, minus the same BFS
  // with this gate added as permanently passable. Zero when the gate is
  // already passable or the bridge does not shorten this route.
  function computeBridgeStepsSaved(mazeGen, maze, playerIndex, gate, activeTimeMs, tideGates) {
    var beforeIds = passableGateIds(maze, activeTimeMs, tideGates);
    var before = mazeGen.bfsRouteDistances(maze, playerIndex, beforeIds)[maze.exitIndex];
    var afterIds = passableGateIds(maze, activeTimeMs, tideGates);
    afterIds[gate.id] = true;
    var after = mazeGen.bfsRouteDistances(maze, playerIndex, afterIds)[maze.exitIndex];
    if (before < 0 || after < 0) return 0;
    return Math.max(0, before - after);
  }

  function gateAcrossFromCell(mazeGen, maze, cellIndex, dx, dy) {
    var x = mazeGen.cellX(maze.cols, cellIndex);
    var y = mazeGen.cellY(maze.cols, cellIndex);
    var nx = x + dx, ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= maze.cols || ny >= maze.rows) return null;
    return mazeGen.canalGateBetween(maze, cellIndex, mazeGen.cellIndex(maze.cols, nx, ny));
  }

  var api = {
    createToolStock: createToolStock,
    canDeployRopeBridge: canDeployRopeBridge,
    deployRopeBridge: deployRopeBridge,
    canSealTideGate: canSealTideGate,
    sealTideGate: sealTideGate,
    passableGateIds: passableGateIds,
    computeBridgeStepsSaved: computeBridgeStepsSaved,
    canBuildRopeBridge: canDeployRopeBridge,
    buildRopeBridge: deployRopeBridge,
    canSealWithChalk: canSealTideGate,
    sealWithChalk: sealTideGate,
    gateAcrossFromCell: gateAcrossFromCell
  };

  root.TL = root.TL || {};
  root.TL.tools = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
