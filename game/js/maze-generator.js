// TIDELINE maze generator: seeded land network that always connects start to
// the lighthouse, plus tide-canal shortcuts laid over walls that stay shut
// to ordinary walking. Pure logic, no DOM, so node tests can require it.
(function (root) {
  'use strict';

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function nextRandom() {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function cellIndex(cols, x, y) { return y * cols + x; }
  function cellX(cols, index) { return index % cols; }
  function cellY(cols, index) { return Math.floor(index / cols); }

  var DIRECTIONS = [
    { name: 'north', dx: 0, dy: -1, wall: 'n', opposite: 's' },
    { name: 'east', dx: 1, dy: 0, wall: 'e', opposite: 'w' },
    { name: 'south', dx: 0, dy: 1, wall: 's', opposite: 'n' },
    { name: 'west', dx: -1, dy: 0, wall: 'w', opposite: 'e' }
  ];

  function buildBlankCells(cols, rows) {
    var cells = [];
    for (var i = 0; i < cols * rows; i++) {
      cells.push({ n: true, e: true, s: true, w: true });
    }
    return cells;
  }

  function carveLandPassage(maze, fromIndex, toIndex) {
    var fx = cellX(maze.cols, fromIndex), fy = cellY(maze.cols, fromIndex);
    var tx = cellX(maze.cols, toIndex), ty = cellY(maze.cols, toIndex);
    for (var d = 0; d < DIRECTIONS.length; d++) {
      var dir = DIRECTIONS[d];
      if (fx + dir.dx === tx && fy + dir.dy === ty) {
        maze.cells[fromIndex][dir.wall] = false;
        maze.cells[toIndex][dir.opposite] = false;
        return true;
      }
    }
    return false;
  }

  function landNeighbors(maze, index) {
    var x = cellX(maze.cols, index), y = cellY(maze.cols, index);
    var out = [];
    for (var d = 0; d < DIRECTIONS.length; d++) {
      var dir = DIRECTIONS[d];
      var nx = x + dir.dx, ny = y + dir.dy;
      if (nx < 0 || ny < 0 || nx >= maze.cols || ny >= maze.rows) continue;
      if (!maze.cells[index][dir.wall]) out.push(cellIndex(maze.cols, nx, ny));
    }
    return out;
  }

  function bfsLandPath(maze, startIndex, goalIndex) {
    var total = maze.cols * maze.rows;
    var cameFrom = new Array(total).fill(-1);
    var queue = [startIndex];
    cameFrom[startIndex] = startIndex;
    for (var head = 0; head < queue.length; head++) {
      var current = queue[head];
      if (current === goalIndex) break;
      var neighbors = landNeighbors(maze, current);
      for (var i = 0; i < neighbors.length; i++) {
        if (cameFrom[neighbors[i]] === -1) {
          cameFrom[neighbors[i]] = current;
          queue.push(neighbors[i]);
        }
      }
    }
    if (cameFrom[goalIndex] === -1) return null;
    var path = [];
    var step = goalIndex;
    while (step !== startIndex) { path.push(step); step = cameFrom[step]; }
    path.push(startIndex);
    path.reverse();
    return path;
  }

  function bfsLandDistances(maze, startIndex) {
    var total = maze.cols * maze.rows;
    var dist = new Array(total).fill(-1);
    var queue = [startIndex];
    dist[startIndex] = 0;
    for (var head = 0; head < queue.length; head++) {
      var current = queue[head];
      var neighbors = landNeighbors(maze, current);
      for (var i = 0; i < neighbors.length; i++) {
        if (dist[neighbors[i]] === -1) {
          dist[neighbors[i]] = dist[current] + 1;
          queue.push(neighbors[i]);
        }
      }
    }
    return dist;
  }

  function carveSpanningMaze(maze, random) {
    var total = maze.cols * maze.rows;
    var visited = new Array(total).fill(false);
    var stack = [maze.startIndex];
    visited[maze.startIndex] = true;
    while (stack.length > 0) {
      var current = stack[stack.length - 1];
      var x = cellX(maze.cols, current), y = cellY(maze.cols, current);
      var options = [];
      for (var d = 0; d < DIRECTIONS.length; d++) {
        var dir = DIRECTIONS[d];
        var nx = x + dir.dx, ny = y + dir.dy;
        if (nx < 0 || ny < 0 || nx >= maze.cols || ny >= maze.rows) continue;
        var next = cellIndex(maze.cols, nx, ny);
        if (!visited[next]) options.push(next);
      }
      if (options.length === 0) { stack.pop(); continue; }
      var chosen = options[Math.floor(random() * options.length)];
      carveLandPassage(maze, current, chosen);
      visited[chosen] = true;
      stack.push(chosen);
    }
  }

  function addLandLoops(maze, random, loopCount) {
    var candidates = [];
    for (var y = 0; y < maze.rows; y++) {
      for (var x = 0; x < maze.cols; x++) {
        var index = cellIndex(maze.cols, x, y);
        if (x + 1 < maze.cols && maze.cells[index].e) candidates.push([index, index + 1]);
        if (y + 1 < maze.rows && maze.cells[index].s) candidates.push([index, index + maze.cols]);
      }
    }
    shuffleInPlace(candidates, random);
    var carved = 0;
    for (var i = 0; i < candidates.length && carved < loopCount; i++) {
      if (carveLandPassage(maze, candidates[i][0], candidates[i][1])) carved++;
    }
  }

  function shuffleInPlace(list, random) {
    for (var i = list.length - 1; i > 0; i--) {
      var j = Math.floor(random() * (i + 1));
      var tmp = list[i]; list[i] = list[j]; list[j] = tmp;
    }
    return list;
  }

  function chooseCanalGates(maze, random, gateCount) {
    var distFromStart = bfsLandDistances(maze, maze.startIndex);
    var candidates = [];
    var minSaving = Math.max(6, Math.floor(maze.cols * 0.45));
    for (var y = 0; y < maze.rows; y++) {
      for (var x = 0; x < maze.cols; x++) {
        var index = cellIndex(maze.cols, x, y);
        var pairs = [];
        if (x + 1 < maze.cols && maze.cells[index].e) pairs.push(index + 1);
        if (y + 1 < maze.rows && maze.cells[index].s) pairs.push(index + maze.cols);
        for (var p = 0; p < pairs.length; p++) {
          var other = pairs[p];
          var detour = Math.abs(distFromStart[index] - distFromStart[other]);
          var landGap = landDistanceBetween(maze, index, other);
          if (landGap >= minSaving && detour >= 2) {
            candidates.push({ a: index, b: other, saving: landGap - 1 });
          }
        }
      }
    }
    shuffleInPlace(candidates, random);
    candidates.sort(function (left, right) { return right.saving - left.saving; });
    var gates = [];
    var usedCells = {};
    var chosenMidpoints = [];
    for (var c = 0; c < candidates.length && gates.length < gateCount; c++) {
      var cand = candidates[c];
      if (usedCells[cand.a] || usedCells[cand.b]) continue;
      if (cand.a === maze.startIndex || cand.b === maze.exitIndex) continue;
      var midX = (cellX(maze.cols, cand.a) + cellX(maze.cols, cand.b)) / 2;
      var midY = (cellY(maze.cols, cand.a) + cellY(maze.cols, cand.b)) / 2;
      var tooClose = false;
      for (var m = 0; m < chosenMidpoints.length; m++) {
        var gap = Math.abs(midX - chosenMidpoints[m].x) + Math.abs(midY - chosenMidpoints[m].y);
        if (gap < 5) { tooClose = true; break; }
      }
      if (tooClose) continue;
      chosenMidpoints.push({ x: midX, y: midY });
      gates.push({
        id: gates.length,
        a: cand.a,
        b: cand.b,
        saving: cand.saving,
        offsetMs: gateOffsetMs(gates.length, gateCount),
        sealedUntilMs: -1,
        bridged: false
      });
      usedCells[cand.a] = true;
      usedCells[cand.b] = true;
    }
    return gates;
  }

  function landDistanceBetween(maze, fromIndex, toIndex) {
    var dist = bfsLandDistances(maze, fromIndex);
    return dist[toIndex];
  }

  function findDeadEnds(maze) {
    var deadEnds = [];
    for (var i = 0; i < maze.cells.length; i++) {
      if (i === maze.startIndex || i === maze.exitIndex) continue;
      if (landNeighbors(maze, i).length === 1) deadEnds.push(i);
    }
    return deadEnds;
  }

  // Tide offsets spread the gates evenly over the 24000 ms cycle:
  // 2 gates -> 0s/12s, 3 gates -> 0s/8s/16s, 4 gates -> 0s/6s/12s/18s.
  function gateOffsetMs(gateIndex, gateCount) {
    if (gateCount <= 0) return 0;
    return Math.floor((24000 / gateCount) * gateIndex);
  }

  // Base ink per level size; the budget formula below is the single source
  // for both the menu preview and gameplay.
  function baseInkForSize(cols, rows) {
    var total = cols * rows;
    if (total <= 108) return 75;
    if (total <= 234) return 130;
    return 229;
  }

  function generateMaze(cols, rows, seed, gateCount) {
    var random = mulberry32(seed);
    var maze = {
      cols: cols,
      rows: rows,
      width: cols,
      height: rows,
      seed: seed >>> 0,
      cells: buildBlankCells(cols, rows),
      startIndex: cellIndex(cols, 0, rows - 1),
      exitIndex: cellIndex(cols, cols - 1, 0),
      gates: []
    };
    maze.startCell = maze.startIndex;
    maze.exitCell = maze.exitIndex;
    carveSpanningMaze(maze, random);
    addLandLoops(maze, random, Math.floor(cols * rows * 0.07));
    maze.gates = chooseCanalGates(maze, random, gateCount);
    maze.landPath = shortestLandPath(maze, maze.startIndex, maze.exitIndex);
    maze.landConnected = maze.landPath !== null;
    maze.totalCells = cols * rows;
    maze.deadEnds = findDeadEnds(maze);
    maze.landDistance = maze.landPath ? maze.landPath.length - 1 : -1;
    maze.baseInk = baseInkForSize(cols, rows);
    maze.inkBudget = computeInkBudget(maze);
    maze.initialInk = maze.inkBudget;
    return maze;
  }

  // B = max(base, ceil(1.5 * D), D + 12) where D is the shortest land path
  // from START to EXIT. Menu preview and gameplay call this same generator,
  // so their budgets and layouts can never disagree for a level-seed pair.
  function computeInkBudget(maze) {
    var d = maze.landPath ? maze.landPath.length - 1 : maze.totalCells;
    var base = baseInkForSize(maze.cols, maze.rows);
    return Math.max(base, Math.ceil(1.5 * d), d + 12);
  }

  function shortestLandPath(maze, startIndex, goalIndex) {
    return bfsLandPath(maze, startIndex, goalIndex);
  }

  function shortestLandDistance(maze, startIndex, goalIndex) {
    var dist = bfsLandDistances(maze, startIndex);
    return dist[goalIndex];
  }

  // Route distance when a chosen set of canal gates is passable on top of
  // the land network. Used for bridge steps-saved and soft-lock audits.
  function routeNeighbors(maze, index, passableGateIds) {
    var out = landNeighbors(maze, index);
    for (var i = 0; i < maze.gates.length; i++) {
      var gate = maze.gates[i];
      if (!passableGateIds[gate.id]) continue;
      if (gate.a === index && out.indexOf(gate.b) === -1) out.push(gate.b);
      if (gate.b === index && out.indexOf(gate.a) === -1) out.push(gate.a);
    }
    return out;
  }

  function bfsRouteDistances(maze, startIndex, passableGateIds) {
    var total = maze.cols * maze.rows;
    var dist = new Array(total).fill(-1);
    var queue = [startIndex];
    dist[startIndex] = 0;
    for (var head = 0; head < queue.length; head++) {
      var neighbors = routeNeighbors(maze, queue[head], passableGateIds);
      for (var i = 0; i < neighbors.length; i++) {
        if (dist[neighbors[i]] === -1) {
          dist[neighbors[i]] = dist[queue[head]] + 1;
          queue.push(neighbors[i]);
        }
      }
    }
    return dist;
  }

  function bfsRoutePath(maze, startIndex, goalIndex, passableGateIds) {
    var total = maze.cols * maze.rows;
    var cameFrom = new Array(total).fill(-1);
    var queue = [startIndex];
    cameFrom[startIndex] = startIndex;
    for (var head = 0; head < queue.length; head++) {
      var current = queue[head];
      if (current === goalIndex) break;
      var neighbors = routeNeighbors(maze, current, passableGateIds);
      for (var i = 0; i < neighbors.length; i++) {
        if (cameFrom[neighbors[i]] === -1) {
          cameFrom[neighbors[i]] = current;
          queue.push(neighbors[i]);
        }
      }
    }
    if (cameFrom[goalIndex] === -1) return null;
    var path = [];
    var step = goalIndex;
    while (step !== startIndex) { path.push(step); step = cameFrom[step]; }
    path.push(startIndex);
    path.reverse();
    return path;
  }

  // Canonical wall edges: one entry per unique wall segment, keyed
  // "x,y,side" with side 'e' (east wall of cell x,y) or 's' (south wall),
  // plus the north border (y=0,'n') and west border (x=0,'w'). The
  // renderer draws exactly these edges, so drawn walls and collision
  // walls are the same data by construction and by test.
  function canonicalWallEdges(maze) {
    var edges = [];
    for (var y = 0; y < maze.rows; y++) {
      for (var x = 0; x < maze.cols; x++) {
        var cell = maze.cells[cellIndex(maze.cols, x, y)];
        if (y === 0 && cell.n) edges.push(x + ',' + y + ',n');
        if (x === 0 && cell.w) edges.push(x + ',' + y + ',w');
        if (cell.e) edges.push(x + ',' + y + ',e');
        if (cell.s) edges.push(x + ',' + y + ',s');
      }
    }
    return edges;
  }

  // Deterministic hash of everything that defines a level-seed maze:
  // walls, gates, start/exit and the ink budget. Preview and gameplay
  // hashes must match for the same level-seed pair.
  function mazeHash(maze) {
    var text = maze.cols + 'x' + maze.rows + ':' + maze.seed + ':' +
      maze.startIndex + '>' + maze.exitIndex + ':B' + maze.inkBudget + ':';
    for (var i = 0; i < maze.cells.length; i++) {
      var c = maze.cells[i];
      text += (c.n ? '1' : '0') + (c.e ? '1' : '0') + (c.s ? '1' : '0') + (c.w ? '1' : '0');
    }
    for (var g = 0; g < maze.gates.length; g++) {
      text += '|G' + maze.gates[g].a + '-' + maze.gates[g].b + '@' + maze.gates[g].offsetMs;
    }
    var hash = 0x811c9dc5;
    for (var k = 0; k < text.length; k++) {
      hash ^= text.charCodeAt(k);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return ('0000000' + hash.toString(16)).slice(-8);
  }

  function canalGateBetween(maze, fromIndex, toIndex) {
    for (var i = 0; i < maze.gates.length; i++) {
      var gate = maze.gates[i];
      if ((gate.a === fromIndex && gate.b === toIndex) ||
          (gate.b === fromIndex && gate.a === toIndex)) return gate;
    }
    return null;
  }

  function gateAdjacentToCell(maze, index) {
    for (var i = 0; i < maze.gates.length; i++) {
      if (maze.gates[i].a === index || maze.gates[i].b === index) return maze.gates[i];
    }
    return null;
  }

  var api = {
    mulberry32: mulberry32,
    generateMaze: generateMaze,
    shortestLandPath: shortestLandPath,
    shortestLandDistance: shortestLandDistance,
    computeInkBudget: computeInkBudget,
    baseInkForSize: baseInkForSize,
    gateOffsetMs: gateOffsetMs,
    landNeighbors: landNeighbors,
    routeNeighbors: routeNeighbors,
    bfsLandPath: bfsLandPath,
    bfsLandDistances: bfsLandDistances,
    bfsRouteDistances: bfsRouteDistances,
    bfsRoutePath: bfsRoutePath,
    canonicalWallEdges: canonicalWallEdges,
    mazeHash: mazeHash,
    canalGateBetween: canalGateBetween,
    gateAdjacentToCell: gateAdjacentToCell,
    cellIndex: cellIndex,
    cellX: cellX,
    cellY: cellY,
    DIRECTIONS: DIRECTIONS
  };

  root.TL = root.TL || {};
  root.TL.mazeGenerator = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
