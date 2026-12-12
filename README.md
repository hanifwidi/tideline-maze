# TIDELINE — The Cartographer's Maze

[![make.fun bounty](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/hanifwidi/tideline-maze/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/hanifwidi/tideline-maze/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)

A maze game about drawing the map while you walk it. The whole labyrinth is
visible from the first second as a faint pencil sketch; your ink turns the
sketch into a chart cell by cell, dead ends earn an ink cross, and the tide
keeps opening and shutting teal canal shortcuts on its own clock.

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

`?shot=cover|tide|finish|levels` plays one real, sequential run through
the same move and tool handlers a human uses (a BFS solver drives it:
dead-end detour, rope bridge, chalk seal, shut canal, lighthouse) and
pauses at each screenshot moment in `screenshots/` — every frame's
steps, visited cells, CHARTED % and ink satisfy the run invariants.
`?selftest=1` runs the logic checks in the browser and writes the
result into `#selftest` and the document title.
`node tests/oracle-test.mjs` runs the full oracle suite headlessly.
