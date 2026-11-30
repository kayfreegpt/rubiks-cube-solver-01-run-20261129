[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/kayfreegpt/rubiks-cube-solver-01-run-20261129/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/kayfreegpt/rubiks-cube-solver-01-run-20261129/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)

# Rubik's Cube solver — two-phase, from scratch

An entry for the [make.fun](https://make.fun) bounty
[**“Build the best Rubik's Cube solver, 29 November 2026”**](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
(competition `rubiks-cube-solver-01-run-20261129`, $175 shared by the 50 best-ranked entries).

`main.ts` is a single self-contained program (Node 22, no dependencies, no
network). It reads each scrambled cube from `$MAKEFUN_INPUT_DIR/<id>/cube.txt`
(Kociemba facelet order, faces U, R, F, D, L, B) and writes a solving move
string to `$MAKEFUN_OUTPUT_DIR/<id>/solution.txt`, answering all 10 cubes of
a set in one run.

## Method

Herbert Kociemba's two-phase algorithm, implemented from scratch:

- **Cube model** — cubie representation (corner/edge permutation and
  orientation) with the 18 face turns in the half-turn metric.
- **Phase 1** — reach the subgroup with oriented corners and edges and the
  UD-slice edges in place, using the twist (2,187), flip (2,048) and slice
  (495) coordinates with combined pruning tables.
- **Phase 2** — solve inside the subgroup using the corner permutation
  (40,320), UD-edge permutation (40,320) and slice permutation (24)
  coordinates, again with combined pruning tables.
- **Search** — iterative-deepening DFS in both phases. Phase 1 is enumerated
  at its minimal depth and two depths beyond; every new subgroup state is
  tried in phase 2 with an improvement-only depth limit. The best total
  found is kept.
- **Tables** — all pruning tables are rebuilt at run time by breadth-first
  search (about a second); no lookup tables are shipped, so the whole
  repository stays far under the 1 MiB cap.

## Determinism and budget

Every budget is a **node count**, never the clock: 10,000,000 search nodes
per cube, at most 1,000,000 nodes for the first phase-2 attempt and 60,000
for later attempts. The program never reads the wall clock, so two runs on
the same set write byte-identical output. A full set runs in about 10 seconds
locally, well inside the 60-second wall budget.

## Practice-set score

On the kit's practice set the entry scores **641,301** (house baseline
two-phase 1.0.0: 564,967), with solutions of 16–22 moves (mean 20.0). On 20
fresh random cubes drawn the same way as the competition's generator it
averaged 19.9 moves, worst 21.

## Files

- `main.ts` — the solver (the whole entry).
- `LICENSE` — MIT.
- `.makefun/owner.json` — the claim file naming the payout wallet.
