# TIDELINE — The Cartographer's Maze

[![make.fun bounty](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/hanifwidi/tideline-maze/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/hanifwidi/tideline-maze/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)

A maze game about drawing the map while you walk it. The whole labyrinth is
visible from the first second as a faint pencil sketch; your ink turns the
sketch into a chart cell by cell, dead ends earn an ink cross, and the tide
keeps opening and shutting teal canal shortcuts on its own clock.

**Depth, measured from the code:** 3 seeded procedural mazes (12×9, 18×13,
24×17 cells) from one generator with a guaranteed land route; 2–4 tide
canals per level on staggered 24-second cycles with HUD countdowns;
permanent rope bridges (1–2 per level) that report steps saved; chalk seals
(2–3 per level) that hold a gate open for a full cycle; an ink budget spent
only on legal steps; CHARTED % counted from unique visited cells (re-walks
never inflate it); dead-end ink crosses; a score out of 2000 (coverage,
mapping, efficiency, ink, speed) with 3 star titles (Navigator, Surveyor,
Master Cartographer); any seed replayable; procedural WebAudio sound; and a
324-check oracle test suite (`node tests/oracle-test.mjs`).

Entry for the [make.fun best maze game bounty](https://make.fun/bounty/best-maze-game-20261212-1200).

## How to play

- **Goal:** reach the gold lighthouse. Winning never requires a full chart.
- **Move:** WASD, arrow keys, or click a neighbouring cell. Movement tweens
  in about 120 ms and held keys keep walking.
- **Ink:** spent only on a legal step that changes your cell. Bumping a wall
  is free. The ink budget covers the land route plus several wrong turns;
  running dry offers a retry on the same seed or a fresh one.
- **CHARTED %:** unique inked cells over the level's fixed cell count —
  re-walking a cell never inflates the score.
- **Tide canals:** teal shortcuts that open and shut on staggered cycles,
  with a countdown in the HUD. The land network always connects start to
  lighthouse, so a closed canal means "wait or detour", never a dead run.
- **Rope (T):** lash a permanent bridge across the canal beside you.
- **Chalk (C):** seal the tide gate beside you open for a full cycle.
- **Levels:** three maze sizes (12×9, 18×13, 24×17) from one seeded
  generator. Type any seed, press R for a random one, Esc for the menu.
- **Score:** coverage, mapping, route efficiency, ink left and speed
  combine into a score out of 2000 and 1–3 stars (Navigator, Surveyor,
  Master Cartographer) on the finish panel.

All art is drawn on a 2D canvas and all sound is procedural WebAudio —
no assets, no network requests, system fonts only.

## Running

```sh
node serve.ts
```

Then open http://localhost:8080.

## Build

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

The output lands in `out/`: `game/`, `screenshots/`, and `dossier.json`.

## Screenshots

`tests/capture-v3.mjs` plays real runs through the same move and tool
handlers a human uses (an adaptive BFS driver explores, builds a rope
bridge, bumps a shut tide gate and seals it, charts 44% with the
lighthouse in reach, then finishes as a two-star Surveyor at 47%
charted; a Level 3 run supplies the fourth frame) and pauses at each
screenshot moment in `screenshots/` — every frame's steps, visited
cells, CHARTED % and ink satisfy the run invariants, asserted by the
capture script. `?shot=cover|tide|finish|levels` stages the older
showcase run in the browser.
`?selftest=1` runs the logic checks in the browser and writes the
result into `#selftest` and the document title.
`node tests/oracle-test.mjs` runs the full oracle suite headlessly.
