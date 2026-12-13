// TIDELINE renderer: draws the whole maze as a thin pencil sketch from the
// first second, then paints the ink layer, canal water, rope bridges, the
// red-cloaked cartographer and the gold lighthouse on top of that sketch.
(function (root) {
  'use strict';

  var PALETTE = {
    sandstone: '#c9a06b',
    sandstoneDark: '#a97e4c',
    paper: '#f7edd8',
    paperInked: '#e9d9b8',
    sketch: '#8a7a63',
    ink: '#274b4f',
    inkBrown: '#5b3a24',
    water: '#2fb3a6',
    waterDeep: '#1d7f78',
    gold: '#f2b63c',
    goldBright: '#ffd968',
    cloak: '#c0392b',
    chalk: '#ffffff'
  };

  function fitView(maze, width, height) {
    var cell = Math.floor(Math.min(width / maze.cols, height / maze.rows));
    var drawnW = cell * maze.cols;
    var drawnH = cell * maze.rows;
    return {
      cell: cell,
      originX: Math.floor((width - drawnW) / 2),
      originY: Math.floor((height - drawnH) / 2),
      width: drawnW,
      height: drawnH
    };
  }

  function cellRect(view, maze, index) {
    var x = index % maze.cols;
    var y = Math.floor(index / maze.cols);
    return {
      x: view.originX + x * view.cell,
      y: view.originY + y * view.cell,
      size: view.cell,
      cx: view.originX + x * view.cell + view.cell / 2,
      cy: view.originY + y * view.cell + view.cell / 2
    };
  }

  function drawPaperAndStone(ctx, maze, view, chart, inkChart) {
    ctx.fillStyle = PALETTE.sandstone;
    ctx.fillRect(view.originX - 6, view.originY - 6, view.width + 12, view.height + 12);
    for (var i = 0; i < maze.cells.length; i++) {
      var r = cellRect(view, maze, i);
      ctx.fillStyle = inkChart.isCellInked(chart, i) ? PALETTE.paperInked : PALETTE.paper;
      ctx.fillRect(r.x, r.y, r.size, r.size);
    }
  }

  function drawWallSegment(ctx, x1, y1, x2, y2, style, width) {
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  // The renderer draws walls from the same canonical edge list the
  // generator and collision use: one entry per unique wall segment,
  // keyed "x,y,side". drawnWallEdges exposes exactly what is drawn so
  // tests can prove renderer edges === generator edges.
  function collectWallEdges(maze) {
    var edges = [];
    for (var y = 0; y < maze.rows; y++) {
      for (var x = 0; x < maze.cols; x++) {
        var cell = maze.cells[y * maze.cols + x];
        if (y === 0 && cell.n) edges.push({ x: x, y: y, side: 'n' });
        if (x === 0 && cell.w) edges.push({ x: x, y: y, side: 'w' });
        if (cell.e) edges.push({ x: x, y: y, side: 'e' });
        if (cell.s) edges.push({ x: x, y: y, side: 's' });
      }
    }
    return edges;
  }

  function drawnWallEdges(maze) {
    return collectWallEdges(maze).map(function (e) { return e.x + ',' + e.y + ',' + e.side; });
  }

  function edgeEndpoints(view, edge) {
    var x = view.originX + edge.x * view.cell;
    var y = view.originY + edge.y * view.cell;
    var s = view.cell;
    if (edge.side === 'n') return [x, y, x + s, y];
    if (edge.side === 's') return [x, y + s, x + s, y + s];
    if (edge.side === 'w') return [x, y, x, y + s];
    return [x + s, y, x + s, y + s];
  }

  function edgeTouchesVisited(maze, edge, chart, inkChart) {
    var index = edge.y * maze.cols + edge.x;
    if (inkChart.isCellInked(chart, index)) return true;
    if (edge.side === 'e' && edge.x + 1 < maze.cols) return inkChart.isCellInked(chart, index + 1);
    if (edge.side === 's' && edge.y + 1 < maze.rows) return inkChart.isCellInked(chart, index + maze.cols);
    if (edge.side === 'n' && edge.y > 0) return inkChart.isCellInked(chart, index - maze.cols);
    if (edge.side === 'w' && edge.x > 0) return inkChart.isCellInked(chart, index - 1);
    return false;
  }

  function drawSketchWalls(ctx, maze, view) {
    ctx.lineCap = 'round';
    var edges = collectWallEdges(maze);
    for (var i = 0; i < edges.length; i++) {
      var p = edgeEndpoints(view, edges[i]);
      drawWallSegment(ctx, p[0], p[1], p[2], p[3], PALETTE.sketch, 2.5);
    }
  }

  function drawInkWalls(ctx, maze, view, chart, inkChart) {
    ctx.lineCap = 'round';
    for (var i = 0; i < maze.cells.length; i++) {
      if (!inkChart.isCellInked(chart, i)) continue;
      var r = cellRect(view, maze, i);
      ctx.fillStyle = 'rgba(39,75,79,0.24)';
      ctx.fillRect(r.x + 2, r.y + 2, r.size - 4, r.size - 4);
    }
    var edges = collectWallEdges(maze);
    for (var e = 0; e < edges.length; e++) {
      if (!edgeTouchesVisited(maze, edges[e], chart, inkChart)) continue;
      var p = edgeEndpoints(view, edges[e]);
      drawWallSegment(ctx, p[0], p[1], p[2], p[3], PALETTE.ink, 4.2);
    }
  }

  // Thin ink trail along the walked route: a polyline through the
  // centres of cells in step order (revisits included), drawn above
  // the ink layer so the journey's direction stays readable. Dots mark
  // first visits.
  function drawInkTrail(ctx, maze, view, chart) {
    var order = chart.trailOrder || [];
    if (order.length < 2) return;
    ctx.strokeStyle = PALETTE.inkBrown;
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (var i = 0; i < order.length; i++) {
      var r = cellRect(view, maze, order[i]);
      if (i === 0) ctx.moveTo(r.cx, r.cy);
      else ctx.lineTo(r.cx, r.cy);
    }
    ctx.stroke();
    ctx.fillStyle = PALETTE.inkBrown;
    var firstVisits = chart.visitedOrder || [];
    for (var k = 0; k < firstVisits.length; k++) {
      var c = cellRect(view, maze, firstVisits[k]);
      ctx.beginPath();
      ctx.arc(c.cx, c.cy, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawDeadEndMarks(ctx, maze, view, chart, inkChart) {
    ctx.strokeStyle = PALETTE.inkBrown;
    ctx.lineWidth = 1.8;
    for (var i = 0; i < maze.deadEnds.length; i++) {
      var index = maze.deadEnds[i];
      if (!inkChart.isCellInked(chart, index)) continue;
      var r = cellRect(view, maze, index);
      var s = r.size * 0.18;
      ctx.beginPath();
      ctx.moveTo(r.cx - s, r.cy - s); ctx.lineTo(r.cx + s, r.cy + s);
      ctx.moveTo(r.cx + s, r.cy - s); ctx.lineTo(r.cx - s, r.cy + s);
      ctx.stroke();
    }
  }

  function gateMidpoint(view, maze, gate) {
    var ra = cellRect(view, maze, gate.a);
    var rb = cellRect(view, maze, gate.b);
    return { x: (ra.cx + rb.cx) / 2, y: (ra.cy + rb.cy) / 2, ra: ra, rb: rb };
  }

  function drawCanalGates(ctx, maze, view, activeTimeMs, tideGates, playerCenter) {
    for (var i = 0; i < maze.gates.length; i++) {
      var gate = maze.gates[i];
      var mid = gateMidpoint(view, maze, gate);
      var open = tideGates.isGateOpen(gate, activeTimeMs);
      var sealed = tideGates.isGateSealed(gate, activeTimeMs);
      var half = view.cell * 0.46;
      var horizontal = mid.ra.cy === mid.rb.cy;
      // v4: an OPEN canal floods both bank cells with a full teal
      // surface so water reads as water, not just a label.
      if (open) {
        ctx.fillStyle = 'rgba(47,179,166,0.55)';
        ctx.fillRect(mid.ra.x + 2, mid.ra.y + 2, mid.ra.size - 4, mid.ra.size - 4);
        ctx.fillRect(mid.rb.x + 2, mid.rb.y + 2, mid.rb.size - 4, mid.rb.size - 4);
      }
      var band = Math.max(9, view.cell * (open ? 0.44 : 0.3));
      ctx.fillStyle = open ? PALETTE.water : PALETTE.waterDeep;
      if (horizontal) ctx.fillRect(mid.x - band / 2, mid.y - half, band, half * 2);
      else ctx.fillRect(mid.x - half, mid.y - band / 2, half * 2, band);
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 1.8;
      for (var wv = -1; wv <= 1; wv++) {
        ctx.beginPath();
        if (horizontal) { ctx.moveTo(mid.x - band / 2 + 1, mid.y + wv * view.cell * 0.22); ctx.lineTo(mid.x + band / 2 - 1, mid.y + wv * view.cell * 0.22); }
        else { ctx.moveTo(mid.x + wv * view.cell * 0.22, mid.y - band / 2 + 1); ctx.lineTo(mid.x + wv * view.cell * 0.22, mid.y + band / 2 - 1); }
        ctx.stroke();
      }
      if (open) {
        // Wave marks on both flooded banks.
        ctx.strokeStyle = 'rgba(255,255,255,0.75)';
        ctx.lineWidth = 1.6;
        var banks = [mid.ra, mid.rb];
        for (var bk = 0; bk < banks.length; bk++) {
          var br = banks[bk];
          for (var wm = -1; wm <= 1; wm++) {
            ctx.beginPath();
            ctx.arc(br.cx + wm * view.cell * 0.2, br.cy + view.cell * 0.26, view.cell * 0.09, Math.PI, 0);
            ctx.stroke();
          }
        }
      }
      if (!open && !gate.bridged) {
        ctx.strokeStyle = PALETTE.sandstoneDark;
        ctx.lineWidth = Math.max(2.2, view.cell * 0.07);
        ctx.beginPath();
        if (horizontal) { ctx.moveTo(mid.x, mid.y - half); ctx.lineTo(mid.x, mid.y + half); }
        else { ctx.moveTo(mid.x - half, mid.y); ctx.lineTo(mid.x + half, mid.y); }
        ctx.stroke();
      }
      drawAnchorPosts(ctx, mid, view.cell);
      if (gate.bridged) drawRopeBridge(ctx, mid, horizontal, view.cell);
      if (sealed) drawChalkSeal(ctx, mid, view.cell);
    }
  }

  // v4: labels draw AFTER the ink trail so trail strokes never cross
  // label text (v3 drew labels inside drawCanalGates, before the trail).
  function drawGateLabels(ctx, maze, view, activeTimeMs, tideGates, playerCenter) {
    for (var i = 0; i < maze.gates.length; i++) {
      var mid = gateMidpoint(view, maze, maze.gates[i]);
      drawGateLabel(ctx, mid, maze.gates[i], activeTimeMs, tideGates, playerCenter, view, maze);
    }
  }

  function drawAnchorPosts(ctx, mid, cell) {
    ctx.fillStyle = PALETTE.inkBrown;
    var r = Math.max(2, cell * 0.07);
    var offsets = [[-0.3, -0.3], [0.3, 0.3]];
    for (var i = 0; i < offsets.length; i++) {
      ctx.beginPath();
      ctx.arc(mid.x + offsets[i][0] * cell, mid.y + offsets[i][1] * cell, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawRopeBridge(ctx, mid, horizontal, cell) {
    ctx.strokeStyle = PALETTE.inkBrown;
    ctx.lineWidth = Math.max(2.4, cell * 0.08);
    ctx.beginPath();
    if (horizontal) { ctx.moveTo(mid.x - cell * 0.5, mid.y); ctx.lineTo(mid.x + cell * 0.5, mid.y); }
    else { ctx.moveTo(mid.x, mid.y - cell * 0.5); ctx.lineTo(mid.x, mid.y + cell * 0.5); }
    ctx.stroke();
    ctx.strokeStyle = '#8a5a33';
    ctx.lineWidth = 1.4;
    for (var k = -2; k <= 2; k++) {
      ctx.beginPath();
      if (horizontal) { ctx.moveTo(mid.x + k * cell * 0.16, mid.y - cell * 0.12); ctx.lineTo(mid.x + k * cell * 0.16, mid.y + cell * 0.12); }
      else { ctx.moveTo(mid.x - cell * 0.12, mid.y + k * cell * 0.16); ctx.lineTo(mid.x + cell * 0.12, mid.y + k * cell * 0.16); }
      ctx.stroke();
    }
  }

  function drawChalkSeal(ctx, mid, cell) {
    ctx.strokeStyle = PALETTE.chalk;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(mid.x, mid.y, cell * 0.24, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(mid.x - cell * 0.1, mid.y);
    ctx.lineTo(mid.x - cell * 0.02, mid.y + cell * 0.1);
    ctx.lineTo(mid.x + cell * 0.13, mid.y - cell * 0.1);
    ctx.stroke();
  }

  function drawGateLabel(ctx, mid, gate, activeTimeMs, tideGates, playerCenter, view, maze) {
    var left = tideGates.secondsUntilToggle(gate, activeTimeMs);
    var text = gate.bridged ? 'BRIDGE' : (tideGates.isGateOpen(gate, activeTimeMs) ? ('OPEN ' + left + 's') : ('SHUT ' + left + 's'));
    ctx.font = 'bold 19px system-ui, sans-serif';
    ctx.textAlign = 'center';
    var w = ctx.measureText(text).width + 14;
    var labelY = mid.y - 34;
    // Keep the label clear of the player sprite standing on a bank.
    if (playerCenter &&
        Math.abs(playerCenter.x - mid.x) < w / 2 + 20 &&
        Math.abs(playerCenter.y - (labelY + 11)) < 30) {
      labelY = mid.y + 14;
    }
    if (labelY < 4) labelY = mid.y + 14;
    // v4: clamp the label fully inside the maze frame on BOTH axes so
    // edge gates never lose a letter (v3 clipped S of SHUT / EN of OPEN).
    var labelX = mid.x;
    if (view && maze) {
      var minX = view.originX + w / 2 + 2;
      var maxX = view.originX + maze.cols * view.cell - w / 2 - 2;
      if (labelX < minX) labelX = minX;
      if (labelX > maxX) labelX = maxX;
      var minY = view.originY + 2;
      var maxY = view.originY + maze.rows * view.cell - 28;
      if (labelY < minY) labelY = minY;
      if (labelY > maxY) labelY = maxY;
    }
    ctx.fillStyle = 'rgba(20,40,44,0.88)';
    ctx.fillRect(labelX - w / 2, labelY, w, 26);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(text, labelX, labelY + 19);
  }

  // Distinctive lighthouse silhouette, 30x38 px at Level 2 cell size:
  // tapered striped tower, lamp room with roof, and a pulsing halo.
  function drawLighthouse(ctx, maze, view, nowMs) {
    var r = cellRect(view, maze, maze.exitIndex);
    var w = r.size * 0.9;
    var h = r.size * 1.02;
    var pulse = 0.5 + 0.5 * Math.sin(nowMs / 420);
    ctx.fillStyle = 'rgba(242,182,60,' + (0.22 + pulse * 0.18).toFixed(3) + ')';
    ctx.beginPath();
    ctx.arc(r.cx, r.cy, r.size * (0.95 + pulse * 0.18), 0, Math.PI * 2);
    ctx.fill();
    // v4: sweeping light beam so the exit reads from across the maze.
    var beamAngle = (nowMs / 2600) % (Math.PI * 2);
    ctx.fillStyle = 'rgba(255,217,104,' + (0.16 + pulse * 0.08).toFixed(3) + ')';
    ctx.beginPath();
    ctx.moveTo(r.cx, r.cy - h * 0.42);
    ctx.arc(r.cx, r.cy - h * 0.42, r.size * 2.6, beamAngle - 0.16, beamAngle + 0.16);
    ctx.closePath();
    ctx.fill();
    var baseY = r.cy + h * 0.48;
    var topY = r.cy - h * 0.12;
    ctx.fillStyle = PALETTE.gold;
    ctx.beginPath();
    ctx.moveTo(r.cx - w * 0.42, baseY);
    ctx.lineTo(r.cx - w * 0.26, topY);
    ctx.lineTo(r.cx + w * 0.26, topY);
    ctx.lineTo(r.cx + w * 0.42, baseY);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fff3cf';
    ctx.fillRect(r.cx - w * 0.34, r.cy - h * 0.02, w * 0.68, h * 0.13);
    ctx.fillRect(r.cx - w * 0.38, r.cy + h * 0.2, w * 0.76, h * 0.13);
    ctx.strokeStyle = PALETTE.inkBrown;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(r.cx - w * 0.42, baseY);
    ctx.lineTo(r.cx - w * 0.26, topY);
    ctx.lineTo(r.cx + w * 0.26, topY);
    ctx.lineTo(r.cx + w * 0.42, baseY);
    ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = PALETTE.inkBrown;
    ctx.fillRect(r.cx - w * 0.34, topY - h * 0.04, w * 0.68, h * 0.06);
    ctx.fillStyle = PALETTE.goldBright;
    ctx.beginPath();
    ctx.arc(r.cx, topY - h * 0.14, w * 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = PALETTE.inkBrown;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = PALETTE.inkBrown;
    ctx.beginPath();
    ctx.moveTo(r.cx - w * 0.3, topY - h * 0.22);
    ctx.lineTo(r.cx, topY - h * 0.4);
    ctx.lineTo(r.cx + w * 0.3, topY - h * 0.22);
    ctx.closePath();
    ctx.fill();
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = PALETTE.inkBrown;
    ctx.fillText('EXIT', r.cx, r.cy + r.size * 0.56);
  }

  function drawStartMark(ctx, maze, view) {
    var r = cellRect(view, maze, maze.startIndex);
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = PALETTE.inkBrown;
    ctx.fillText('START', r.cx, r.cy + r.size * 0.46);
  }

  // Cartographer sprite sized to the cell: 33x37 px with a 43 px halo at
  // Level 2; on denser levels the sprite follows the cell and the halo
  // keeps the player findable.
  function drawPlayer(ctx, view, px, py, nowMs) {
    var cx = view.originX + (px + 0.5) * view.cell;
    var cy = view.originY + (py + 0.5) * view.cell;
    var w = view.cell * 0.84;
    var h = view.cell * 0.94;
    var halo = Math.max(38, view.cell * 1.08);
    var bob = Math.sin(nowMs / 180) * view.cell * 0.02;
    ctx.fillStyle = 'rgba(255,217,104,0.45)';
    ctx.beginPath();
    ctx.arc(cx, cy, halo / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(192,57,43,0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, halo / 2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + h * 0.42, w * 0.42, h * 0.1, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PALETTE.cloak;
    ctx.beginPath();
    ctx.moveTo(cx, cy - h * 0.48 + bob);
    ctx.lineTo(cx + w * 0.5, cy + h * 0.42);
    ctx.lineTo(cx - w * 0.5, cy + h * 0.42);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#7e241a';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = '#f3c99b';
    ctx.beginPath();
    ctx.arc(cx, cy - h * 0.24 + bob, w * 0.24, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PALETTE.goldBright;
    ctx.beginPath();
    ctx.arc(cx + w * 0.42, cy + h * 0.08 + bob, w * 0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = PALETTE.inkBrown;
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }

  function drawMazeScene(ctx, state, width, height, nowMs) {
    var maze = state.maze;
    var view = fitView(maze, width, height);
    ctx.fillStyle = '#e8d3a8';
    ctx.fillRect(0, 0, width, height);
    drawPaperAndStone(ctx, maze, view, state.chart, root.TL.inkChart);
    drawSketchWalls(ctx, maze, view);
    drawInkWalls(ctx, maze, view, state.chart, root.TL.inkChart);
    var playerCenter = {
      x: view.originX + (state.px + 0.5) * view.cell,
      y: view.originY + (state.py + 0.5) * view.cell
    };
    drawCanalGates(ctx, maze, view, state.activeTimeMs, root.TL.tideGates, playerCenter);
    drawDeadEndMarks(ctx, maze, view, state.chart, root.TL.inkChart);
    drawInkTrail(ctx, maze, view, state.chart);
    drawGateLabels(ctx, maze, view, state.activeTimeMs, root.TL.tideGates, playerCenter);
    drawStartMark(ctx, maze, view);
    drawLighthouse(ctx, maze, view, nowMs);
    drawPlayer(ctx, view, state.px, state.py, nowMs);
    return view;
  }

  function drawPreview(ctx, maze, width, height) {
    var view = fitView(maze, width, height);
    ctx.fillStyle = '#e8d3a8';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = PALETTE.paper;
    ctx.fillRect(view.originX, view.originY, view.width, view.height);
    drawSketchWalls(ctx, maze, view);
    for (var i = 0; i < maze.gates.length; i++) {
      var mid = gateMidpoint(view, maze, maze.gates[i]);
      ctx.fillStyle = PALETTE.water;
      ctx.beginPath();
      ctx.arc(mid.x, mid.y, Math.max(2, view.cell * 0.16), 0, Math.PI * 2);
      ctx.fill();
    }
    var exit = cellRect(view, maze, maze.exitIndex);
    ctx.fillStyle = PALETTE.gold;
    ctx.beginPath();
    ctx.arc(exit.cx, exit.cy, Math.max(3, view.cell * 0.24), 0, Math.PI * 2);
    ctx.fill();
    var start = cellRect(view, maze, maze.startIndex);
    ctx.fillStyle = PALETTE.cloak;
    ctx.beginPath();
    ctx.arc(start.cx, start.cy, Math.max(2.4, view.cell * 0.18), 0, Math.PI * 2);
    ctx.fill();
  }

  var api = {
    PALETTE: PALETTE,
    fitView: fitView,
    cellRect: cellRect,
    collectWallEdges: collectWallEdges,
    drawnWallEdges: drawnWallEdges,
    drawInkTrail: drawInkTrail,
    drawMazeScene: drawMazeScene,
    drawPreview: drawPreview
  };

  root.TL = root.TL || {};
  root.TL.renderer = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
