// TIDELINE renderer: the whole maze is visible from the first second
// as a faint pencil sketch. Ink fills charted cells, canals carry
// their state in colour and shape, gate labels are placed by a
// collision-aware layout that never covers the cartographer, the
// lighthouse or another label, and the exit landmark keeps a fixed
// readable size on every level.
(function (root) {
  'use strict';

  var PALETTE = {
    sandstone: '#c9a06b',
    sandstoneDark: '#a97e4c',
    paper: '#fff3d6',
    paperInked: '#bfd4c0',
    sketch: '#9a8667',
    ink: '#17474b',
    inkBrown: '#70321c',
    trail: '#8f462a',
    water: '#0b9593',
    waterDeep: '#467574',
    sealBlue: '#3770a2',
    gold: '#f2b63c',
    goldBright: '#ffd968',
    cloak: '#cf3521',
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

  // Walls are drawn from the same canonical edge list the generator
  // and collision use, one entry per unique segment keyed "x,y,side",
  // so tests can prove renderer edges === generator edges.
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
      ctx.fillStyle = 'rgba(24,103,99,0.11)';
      ctx.fillRect(r.x + 2, r.y + 2, r.size - 4, r.size - 4);
    }
    var edges = collectWallEdges(maze);
    for (var e = 0; e < edges.length; e++) {
      if (!edgeTouchesVisited(maze, edges[e], chart, inkChart)) continue;
      var p = edgeEndpoints(view, edges[e]);
      drawWallSegment(ctx, p[0], p[1], p[2], p[3], PALETTE.ink, 4.2);
    }
  }

  // Ink trail: a polyline through the centres of walked cells in step
  // order, with a dot on every first visit.
  function drawInkTrail(ctx, maze, view, chart) {
    var order = chart.trailOrder || [];
    if (order.length < 2) return;
    ctx.strokeStyle = PALETTE.trail;
    ctx.lineWidth = 3.5;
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
      var s = r.size * 0.16;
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

  // The two bank cells of a canal: one rectangle drives the water
  // footprint, the label reserve and the leader-line anchor.
  function banksRect(mid) {
    var a = mid.ra;
    var b = mid.rb;
    return {
      x: Math.min(a.x, b.x),
      y: Math.min(a.y, b.y),
      w: Math.abs(a.x - b.x) + a.size,
      h: Math.abs(a.y - b.y) + a.size
    };
  }

  function roundedBox(ctx, x, y, w, h, radius, fill, stroke, weight) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = weight;
      ctx.stroke();
    }
  }

  function disc(ctx, x, y, r, fill, stroke, weight) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = weight;
      ctx.stroke();
    }
  }

  // Canal gates carry their state in shape as well as colour: open
  // water floods both banks, a shut gate shows a barred sluice, a
  // bridge lays wooden planks across, and a chalk seal stamps a blue
  // disc with a check mark.
  function drawCanalGates(ctx, maze, view, activeTimeMs, tideGates) {
    var c = view.cell;
    for (var i = 0; i < maze.gates.length; i++) {
      var gate = maze.gates[i];
      var mid = gateMidpoint(view, maze, gate);
      var horizontal = mid.ra.cy === mid.rb.cy;
      var status = tideGates.getGateState(gate, activeTimeMs);
      ctx.save();
      ctx.translate(mid.x, mid.y);
      if (!horizontal) ctx.rotate(Math.PI / 2);
      var deep = status.sealed ? PALETTE.sealBlue : (status.passable ? PALETTE.water : PALETTE.waterDeep);
      var shallow = status.sealed ? '#79bbd3' : (status.passable ? '#4dc4b6' : '#89ae9e');
      var grad = ctx.createLinearGradient(0, -c / 2, 0, c / 2);
      grad.addColorStop(0, deep);
      grad.addColorStop(0.55, shallow);
      grad.addColorStop(1, deep);
      var span = status.passable ? c - 3 : c * 0.32;
      roundedBox(ctx, -span, -c / 2 + 3, span * 2, c - 6, 4, grad, deep, 1.4);
      ctx.strokeStyle = '#ddfff0';
      ctx.lineWidth = 1.8;
      for (var k = -1; k <= 1; k++) {
        ctx.beginPath();
        for (var j = 0; j <= 36; j++) {
          var u = j / 36;
          var wx = (u * 2 - 1) * (span - 3);
          var wy = k * c * 0.25 + Math.sin(5 * Math.PI * u + k) * 1.8;
          if (j === 0) ctx.moveTo(wx, wy); else ctx.lineTo(wx, wy);
        }
        ctx.stroke();
      }
      if (!status.passable) {
        roundedBox(ctx, -6, -c * 0.47, 12, c * 0.94, 2, '#8e3523', '#522f23', 2);
        ctx.fillStyle = '#ffd692';
        for (var s = -2; s <= 2; s++) ctx.fillRect(-4, s * c * 0.16 - 1.6, 8, 3.2);
      } else if (status.bridged) {
        roundedBox(ctx, -c * 0.77, -c * 0.27, c * 1.54, c * 0.54, 3, '#523119');
        for (var p = -3; p <= 3; p++) {
          roundedBox(ctx, (p - 0.4) * c * 0.21, -c * 0.21, c * 0.17, c * 0.42, 1, p % 2 ? '#e9a452' : '#ffda87');
        }
        for (var v = -1; v <= 1; v += 2) {
          for (var q = -1; q <= 1; q += 2) {
            disc(ctx, q * c * 0.7, v * c * 0.24, 3.1, '#ffda90', '#64361e', 1.8);
          }
        }
      } else if (status.sealed) {
        disc(ctx, 0, 0, c * 0.28, '#274668', '#faf5d4', 2.4);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.3;
        ctx.beginPath();
        ctx.moveTo(-c * 0.13, 0);
        ctx.lineTo(-c * 0.035, c * 0.1);
        ctx.lineTo(c * 0.14, -c * 0.12);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function overlaps(a, b, gap) {
    return a.x < b.x + b.w + gap && b.x < a.x + a.w + gap &&
           a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;
  }

  function around(x, y, r) {
    return { x: x - r, y: y - r, w: r * 2, h: r * 2 };
  }

  // Fixed landmark geometry: a 38x42 tower reserve at the top of the
  // exit cell and a 60x26 EXIT tag to its left, identical on all
  // levels so dense mazes keep a readable exit.
  function beaconGeometry(view, maze) {
    var end = cellRect(view, maze, maze.exitIndex);
    var x = Math.min(end.cx, view.originX + view.width - 21);
    var y = view.originY + 4;
    return {
      x: x,
      y: y,
      tower: { x: x - 19, y: y, w: 38, h: 42 },
      tag: { x: x - 86, y: y + 7, w: 60, h: 26 }
    };
  }

  function gateLabelText(gate, activeTimeMs, tideGates) {
    var status = tideGates.getGateState(gate, activeTimeMs);
    var toggle = tideGates.secondsUntilToggle(gate, activeTimeMs);
    var sealLeft = Math.max(1, Math.ceil(Math.round(gate.sealedUntilMs - activeTimeMs) / 1000));
    if (status.bridged) return { word: 'BRIDGE', suffix: '', color: '#7a4a21' };
    if (status.sealed) return { word: 'SEAL', suffix: sealLeft + 's', color: '#2f4d84' };
    if (status.passable) return { word: 'OPEN', suffix: toggle + 's', color: '#00665f' };
    return { word: 'SHUT', suffix: toggle + 's', color: '#a03a26' };
  }

  // Deterministic label layout. Every candidate is tested at its
  // final whole-pixel box against reserves for the player, the EXIT
  // tower and tag, the START pill, every canal's bank cells and the
  // labels already placed, keeping at least 6 px of clearance and
  // staying 5 px inside the board. Long sides of the canal are tried
  // first (the less charted side wins for stacked banks), then the
  // other axis, diagonals, expanding rings and a radial fallback.
  function layoutGateLabels(ctx, maze, view, activeTimeMs, tideGates, player, chart) {
    var c = view.cell;
    var beacon = beaconGeometry(view, maze);
    var start = cellRect(view, maze, maze.startIndex);
    var avoid = [
      around(player.x, player.y, Math.max(21, c * 0.55)),
      beacon.tower,
      beacon.tag,
      around(start.cx, start.cy, Math.max(24, c * 0.5))
    ];
    var mids = maze.gates.map(function (g) { return gateMidpoint(view, maze, g); });
    var banks = mids.map(banksRect);
    banks.forEach(function (b) { avoid.push(b); });
    var placed = [];
    ctx.save();
    ctx.font = '800 18px system-ui, sans-serif';
    maze.gates.forEach(function (gate, i) {
      var mid = mids[i];
      var bank = banks[i];
      var label = gateLabelText(gate, activeTimeMs, tideGates);
      var text = label.word + (label.suffix ? ' ' + label.suffix : '');
      // Width is measured on a two-digit template so crossing the
      // 10-second mark never makes a label jump sideways.
      var template = label.word + (label.suffix ? ' 88s' : '');
      var w = Math.ceil(ctx.measureText(template).width) + 18;
      var h = 28;
      var stacked = bank.h > bank.w;
      function sideInk(dir) {
        if (!chart) return 0;
        var col = (gate.a % maze.cols) + dir;
        if (col < 0 || col >= maze.cols) return 3;
        return Number(!!chart.inked[gate.a + dir]) + Number(!!chart.inked[gate.b + dir]);
      }
      var westFirst = stacked && sideInk(-1) < sideInk(1);
      var positions = stacked
        ? [[westFirst ? -1 : 1, 0], [westFirst ? 1 : -1, 0], [0, -1], [0, 1]]
        : [[0, -1], [0, 1], [1, 0], [-1, 0]];
      positions = positions.concat([[1, -1], [-1, -1], [1, 1], [-1, 1]]);
      var chosen = null;
      function test(cx, cy) {
        var x = Math.round(cx - w / 2);
        var y = Math.round(cy - h / 2);
        var box = { x: x, y: y, w: w, h: h };
        if (x < view.originX + 5 || y < view.originY + 5 ||
            x + w > view.originX + view.width - 5 ||
            y + h > view.originY + view.height - 5) return false;
        if (avoid.some(function (a) { return overlaps(a, box, 6); })) return false;
        chosen = box;
        return true;
      }
      for (var ring = 0; ring <= 2 && !chosen; ring++) {
        var gap = Math.max(9, Math.ceil(c * 0.05) + 7);
        var dx = (bank.w + w) / 2 + gap + ring * 16;
        var dy = (bank.h + h) / 2 + gap + ring * 16;
        for (var j = 0; j < positions.length && !chosen; j++) {
          var dir = positions[j];
          var ax = mid.x + dir[0] * dx;
          var ay = mid.y + dir[1] * dy;
          if (dir[0] === 0) ax = Math.max(view.originX + w / 2 + 5, Math.min(view.originX + view.width - w / 2 - 5, ax));
          if (dir[1] === 0) ay = Math.max(view.originY + h / 2 + 5, Math.min(view.originY + view.height - h / 2 - 5, ay));
          test(ax, ay);
        }
      }
      if (!chosen) {
        for (var r = 1; r <= 6 && !chosen; r++) {
          for (var k = 0; k < 16 && !chosen; k++) {
            test(mid.x + (c + r * 17) * Math.cos(k * Math.PI / 8),
                 mid.y + (c + r * 17) * Math.sin(k * Math.PI / 8));
          }
        }
      }
      if (!chosen) return;
      avoid.push(chosen);
      placed.push({ text: text, rect: chosen, color: label.color, gate: bank, center: { x: mid.x, y: mid.y } });
    });
    ctx.restore();
    return placed;
  }

  function drawGateLabels(ctx, labels) {
    ctx.save();
    ctx.font = '800 18px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    labels.forEach(function (item) {
      var rect = item.rect;
      var bank = item.gate;
      var mid = item.center;
      var x = Math.max(rect.x + 5, Math.min(mid.x, rect.x + rect.w - 5));
      var y = Math.max(rect.y + 5, Math.min(mid.y, rect.y + rect.h - 5));
      var u = Math.max(bank.x + 4, Math.min(x, bank.x + bank.w - 4));
      var v = Math.max(bank.y + 4, Math.min(y, bank.y + bank.h - 4));
      drawWallSegment(ctx, u, v, x, y, '#fff4d8', 4.5);
      drawWallSegment(ctx, u, v, x, y, item.color, 2);
    });
    labels.forEach(function (item) {
      var b = item.rect;
      roundedBox(ctx, b.x, b.y, b.w, b.h, 5, item.color, '#fff7e3', 2);
      ctx.fillStyle = '#fffdf0';
      ctx.fillText(item.text, b.x + b.w / 2, b.y + b.h / 2 + 0.5);
    });
    ctx.restore();
  }

  function drawBeam(ctx, maze, view, nowMs) {
    var beacon = beaconGeometry(view, maze);
    var x = beacon.x;
    var y = beacon.y + 13;
    var glow = ctx.createLinearGradient(x, y, x - 152, y + 55);
    glow.addColorStop(0, 'rgba(255,172,24,0.78)');
    glow.addColorStop(1, 'rgba(255,202,58,0)');
    ctx.save();
    ctx.beginPath();
    ctx.fillStyle = glow;
    ctx.moveTo(x, y);
    var sway = 20 + 8 * Math.sin(nowMs / 1600);
    ctx.lineTo(x - 162, y + sway);
    ctx.lineTo(x - 145, y + sway + 80);
    ctx.fill();
    disc(ctx, x, y + 4, 34, 'rgba(252,191,63,0.28)');
    ctx.restore();
  }

  function drawLighthouse(ctx, maze, view, player) {
    var beacon = beaconGeometry(view, maze);
    var tag = beacon.tag;
    ctx.save();
    if (!overlaps(around(player.x, player.y, Math.max(20, view.cell * 0.55)), tag, 3)) {
      roundedBox(ctx, tag.x, tag.y, tag.w, tag.h, 4, '#ffcd61', '#654520', 1.6);
      ctx.fillStyle = '#3e2a17';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '900 17px system-ui, sans-serif';
      ctx.fillText('EXIT', tag.x + 30, tag.y + 13);
    }
    ctx.translate(beacon.x, beacon.y);
    var brown = '#54301c';
    ctx.strokeStyle = brown;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-15, 39);
    ctx.lineTo(-8, 16);
    ctx.lineTo(8, 16);
    ctx.lineTo(15, 39);
    ctx.closePath();
    ctx.fillStyle = '#fffae2';
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#c84522';
    ctx.beginPath();
    ctx.moveTo(-9, 21);
    ctx.lineTo(9, 21);
    ctx.lineTo(11, 27);
    ctx.lineTo(-11, 27);
    ctx.fill();
    ctx.fillStyle = brown;
    ctx.fillRect(-3, 31, 6, 9);
    roundedBox(ctx, -18, 38, 36, 4, 1, brown);
    roundedBox(ctx, -9, 7, 18, 10, 1, '#ffcf34', brown, 2);
    disc(ctx, 0, 12, 3.2, '#ffffc7');
    roundedBox(ctx, -12, 16, 24, 3, 1, brown);
    ctx.beginPath();
    ctx.moveTo(-12, 8);
    ctx.lineTo(0, 0);
    ctx.lineTo(12, 8);
    ctx.closePath();
    ctx.fillStyle = '#ec662c';
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawStartMark(ctx, maze, view) {
    var r = cellRect(view, maze, maze.startIndex);
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 12px system-ui, sans-serif';
    var x = Math.max(r.cx, view.originX + 23);
    var y = r.y + r.size - 10;
    roundedBox(ctx, x - 23, y - 8, 46, 17, 3, '#254b4c');
    ctx.fillStyle = '#ffefd0';
    ctx.fillText('START', x, y);
    ctx.restore();
  }

  // Hooded cartographer with a brass lantern, scaled to the cell so
  // the figure stays findable on the densest level.
  function drawPlayer(ctx, view, px, py, nowMs) {
    var size = view.cell;
    var x = view.originX + (px + 0.5) * size;
    var y = view.originY + (py + 0.5) * size;
    ctx.save();
    ctx.translate(x, y);
    disc(ctx, 0, 0, Math.max(19, size * 0.52), 'rgba(255,216,98,0.56)', '#fff2bd', 2.5);
    var scale = Math.min(1.23, Math.max(0.81, size / 46));
    ctx.scale(scale, scale);
    ctx.translate(0, Math.sin(nowMs / 220) * 0.7);
    ctx.strokeStyle = '#562721';
    ctx.lineWidth = 2.1;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.ellipse(0, 17, 17, 4, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(80,59,40,0.67)';
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-18, 16);
    ctx.quadraticCurveTo(-13, 10, -10, 0);
    ctx.lineTo(8, 0);
    ctx.lineTo(15, 16);
    ctx.quadraticCurveTo(0, 21, -18, 16);
    ctx.closePath();
    ctx.fillStyle = PALETTE.cloak;
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-8, 5);
    ctx.lineTo(-15, 15);
    ctx.lineTo(-3, 14);
    ctx.fillStyle = '#ff7150';
    ctx.fill();
    disc(ctx, 0, -6, 13.6, '#e64828', '#562721', 2.3);
    roundedBox(ctx, -8.5, -10, 18, 14, 7, '#ffdaa4', '#7c3527', 1.5);
    disc(ctx, -3, -4, 1.7, '#341d16');
    disc(ctx, 4, -4, 1.7, '#341d16');
    disc(ctx, 0, 8, 2.8, '#ffde78', '#732b1d', 1.1);
    disc(ctx, 15, 5, 9, 'rgba(255,253,161,0.48)');
    roundedBox(ctx, 11, 0, 9, 12, 2, '#ffce46', '#5b3518', 1.7);
    ctx.fillStyle = '#fffec0';
    ctx.fillRect(14, 3, 3, 6);
    ctx.restore();
  }

  function drawMazeScene(ctx, state, width, height, nowMs) {
    var maze = state.maze;
    var view = fitView(maze, width, height);
    ctx.fillStyle = '#e8d3a8';
    ctx.fillRect(0, 0, width, height);
    drawPaperAndStone(ctx, maze, view, state.chart, root.TL.inkChart);
    drawBeam(ctx, maze, view, nowMs);
    drawSketchWalls(ctx, maze, view);
    drawInkWalls(ctx, maze, view, state.chart, root.TL.inkChart);
    drawInkTrail(ctx, maze, view, state.chart);
    drawDeadEndMarks(ctx, maze, view, state.chart, root.TL.inkChart);
    drawCanalGates(ctx, maze, view, state.activeTimeMs, root.TL.tideGates);
    var playerCenter = {
      x: view.originX + (state.px + 0.5) * view.cell,
      y: view.originY + (state.py + 0.5) * view.cell
    };
    drawStartMark(ctx, maze, view);
    drawLighthouse(ctx, maze, view, playerCenter);
    var labels = layoutGateLabels(ctx, maze, view, state.activeTimeMs, root.TL.tideGates, playerCenter, state.chart);
    drawGateLabels(ctx, labels);
    // On completion the lighthouse itself marks the arrival, so the
    // cartographer steps out of the frame and the whole chart shows.
    if (state.screen !== 'finished') drawPlayer(ctx, view, state.px, state.py, nowMs);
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
    layoutGateLabels: layoutGateLabels,
    drawMazeScene: drawMazeScene,
    drawPreview: drawPreview
  };

  root.TL = root.TL || {};
  root.TL.renderer = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
