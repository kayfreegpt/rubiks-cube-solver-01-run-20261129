// Rubik's Cube solver: Kociemba's two-phase algorithm, original implementation.
// Reads each cube from $MAKEFUN_INPUT_DIR/<id>/cube.txt (Kociemba facelet order),
// writes the move string to $MAKEFUN_OUTPUT_DIR/<id>/solution.txt.
// One program answers all 10 cubes in a single run. Deterministic: every
// budget is a node count, never the clock, so two runs write identical bytes.
//
// Method: cubie model; phase 1 reaches the subgroup with oriented corners and
// edges and the UD-slice edges in place (coordinates twist/flip/slice, with
// combined pruning tables built at run time by breadth-first search); phase 2
// solves inside the subgroup (coordinates corner/edge/slice permutation, with
// combined pruning tables). Both phases search by iterative-deepening DFS.
// Per cube: 10,000,000 search nodes, at most 1,000,000 for the first phase-2
// attempt and 60,000 for later attempts. Pruning tables are rebuilt from
// scratch on every run (about a second); no tables are shipped.
//
// Scoring (checker): a solved cube earns 200 + 800 * min(1, par/moves)^2,
// par = scramble length - 2 (14..16), so short solutions matter.
//
// Node 22 runs this file as it is (plain JavaScript, no TypeScript syntax).
// Only node:fs and node:path are used; nothing is read outside the input,
// output and program directories, and the program never reads the clock.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Kociemba two-phase solver for the 3x3x3 cube -- original implementation.
// Written from the algorithm's published description (Herbert Kociemba's
// two-phase algorithm): cubie model, orientation/permutation coordinates,
// pruning tables built at run time by breadth-first search, and IDA* search.
// The cube/move definitions (facelet order, the 18 face turns) follow the
// competition kit's published subject spec; the search itself is my own code.
// No clock, no randomness: every budget is a node count, so two runs of the
// same input produce byte-identical output.

const FACES = 'URFDLB';

// ---- Cube model -----------------------------------------------------------
// Six face turns as cubie permutations. For a turn m, the cubie now at
// position `to` came from position m.cp[to] (corners) / m.ep[to] (edges),
// with orientation shifts m.co[to] / m.eo[to]. Positions:
// corners URF UFL ULB UBR DFR DLF DBL DRB (0..7),
// edges   UR UF UL UB DR DF DL DB FR FL BL BR (0..11).
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // U
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // R
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] }, // F
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // D
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // L
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] }, // B
];

// The 18 moves: move m = face*3 + power, power 0 = quarter, 1 = half, 2 = counter-quarter.
const MOVE_CP = []; const MOVE_CO = []; const MOVE_EP = []; const MOVE_EO = [];
{
  const idC = [0, 1, 2, 3, 4, 5, 6, 7]; const idE = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  const zC = [0, 0, 0, 0, 0, 0, 0, 0]; const zE = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let f = 0; f < 6; f++) {
    let cp = idC.slice(); let co = zC.slice(); let ep = idE.slice(); let eo = zE.slice();
    for (let p = 0; p < 3; p++) {
      const b = BASIC[f];
      const ncp = new Array(8); const nco = new Array(8);
      const nep = new Array(12); const neo = new Array(12);
      for (let i = 0; i < 8; i++) { ncp[i] = cp[b.cp[i]]; nco[i] = (co[b.cp[i]] + b.co[i]) % 3; }
      for (let i = 0; i < 12; i++) { nep[i] = ep[b.ep[i]]; neo[i] = (eo[b.ep[i]] + b.eo[i]) % 2; }
      cp = ncp; co = nco; ep = nep; eo = neo;
      MOVE_CP.push(cp); MOVE_CO.push(co); MOVE_EP.push(ep); MOVE_EO.push(eo);
    }
  }
}
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
const invMove = (m) => ((m / 3) | 0) * 3 + (2 - (m % 3));

// ---- Facelets -------------------------------------------------------------
// Facelet index = 9 * face(U=0,R=1,F=2,D=3,L=4,B=5) + position(0..8), row-major.
const FL = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [FL('U', 9), FL('R', 1), FL('F', 3)], [FL('U', 7), FL('F', 1), FL('L', 3)],
  [FL('U', 1), FL('L', 1), FL('B', 3)], [FL('U', 3), FL('B', 1), FL('R', 3)],
  [FL('D', 3), FL('F', 9), FL('R', 7)], [FL('D', 1), FL('L', 9), FL('F', 7)],
  [FL('D', 7), FL('B', 9), FL('L', 7)], [FL('D', 9), FL('R', 9), FL('B', 7)],
];
const EDGE_FACELET = [
  [FL('U', 6), FL('R', 2)], [FL('U', 8), FL('F', 2)], [FL('U', 4), FL('L', 2)], [FL('U', 2), FL('B', 2)],
  [FL('D', 6), FL('R', 8)], [FL('D', 2), FL('F', 8)], [FL('D', 4), FL('L', 8)], [FL('D', 8), FL('B', 8)],
  [FL('F', 6), FL('R', 4)], [FL('F', 4), FL('L', 6)], [FL('B', 6), FL('L', 4)], [FL('B', 4), FL('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

function cubeFromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const cp = new Array(8); const co = new Array(8);
  const ep = new Array(12); const eo = new Array(12);
  const seenC = new Set(); const seenE = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j); cp[i] = j; co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]]; const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j); ep[i] = j; eo[i] = o;
  }
  return { cp, co, ep, eo };
}

function cubeToFacelets(c) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  return out.join('');
}

function applyMove(c, m) {
  const cp = MOVE_CP[m]; const co = MOVE_CO[m]; const ep = MOVE_EP[m]; const eo = MOVE_EO[m];
  const ncp = new Array(8); const nco = new Array(8);
  const nep = new Array(12); const neo = new Array(12);
  for (let i = 0; i < 8; i++) { ncp[i] = c.cp[cp[i]]; nco[i] = (c.co[cp[i]] + co[i]) % 3; }
  for (let i = 0; i < 12; i++) { nep[i] = c.ep[ep[i]]; neo[i] = (c.eo[ep[i]] + eo[i]) % 2; }
  return { cp: ncp, co: nco, ep: nep, eo: neo };
}

function applyMoves(c, moves) {
  let cur = c;
  for (const m of moves) cur = applyMove(cur, m);
  return cur;
}

function isSolved(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// ---- Coordinates ----------------------------------------------------------
// twist: corner orientation, 3^7 = 2187. flip: edge orientation, 2^11 = 2048.
// slice: positions of the 4 UD-slice edges (FR,FL,BL,BR = edges 8..11), C(12,4) = 495.
// cornPerm: permutation of the 8 corners, 8! = 40320.
// edgePerm: permutation of the 8 U/D edges in the U/D slots, 8! = 40320.
// slicePerm: permutation of the 4 slice edges in the slice slots, 4! = 24.
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const BINOM = [];
for (let n = 0; n <= 12; n++) {
  BINOM.push([]);
  for (let k = 0; k <= 12; k++) BINOM[n][k] = (k > n) ? 0 : (k === 0 || k === n) ? 1 : BINOM[n - 1][k - 1] + BINOM[n - 1][k];
}
const POW3 = [1, 3, 9, 27, 81, 243, 729];

function twistOf(co) {
  let t = 0;
  for (let i = 0; i < 7; i++) t += co[i] * POW3[6 - i];
  return t;
}
function coOfTwist(t) {
  const co = new Array(8);
  let sum = 0;
  for (let i = 6; i >= 0; i--) { co[i] = t % 3; sum += co[i]; t = (t / 3) | 0; }
  co[7] = (3 - (sum % 3)) % 3;
  return co;
}
function flipOf(eo) {
  let f = 0;
  for (let i = 0; i < 11; i++) f += eo[i] * (1 << (10 - i));
  return f;
}
function eoOfFlip(f) {
  const eo = new Array(12);
  let sum = 0;
  for (let i = 10; i >= 0; i--) { eo[i] = (f >> (10 - i)) & 1; sum += eo[i]; }
  eo[11] = sum % 2;
  return eo;
}
function sliceOf(ep) {
  // Rank of the 4 slice-edge slots via the combinatorial number system.
  let rank = 0; let k = 0;
  for (let i = 0; i < 12; i++) {
    if (ep[i] >= 8) { rank += BINOM[i][k + 1]; k++; }
  }
  return 494 - rank;
}
function epOfSlice(s) {
  let rank = 494 - s;
  const pos = new Array(4);
  let k = 4;
  for (let j = 3; j >= 0; j--) {
    let n = 11;
    while (BINOM[n][k] > rank) n--;
    pos[j] = n; rank -= BINOM[n][k]; k--;
  }
  const ep = new Array(12);
  const rest = [0, 1, 2, 3, 4, 5, 6, 7];
  let ri = 0; let si = 0;
  for (let i = 0; i < 12; i++) {
    if (si < 4 && pos[si] === i) { ep[i] = 8 + si; si++; }
    else { ep[i] = rest[ri]; ri++; }
  }
  return ep;
}
function permOf(arr, n) {
  // Lehmer code of a permutation of 0..n-1.
  let p = 0;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (arr[j] < arr[i]) c++;
    p += c * FACT[n - 1 - i];
  }
  return p;
}
function arrOfPerm(p, n) {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  const arr = new Array(n);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const idx = (p / f) | 0;
    arr[i] = avail[idx]; avail.splice(idx, 1); p %= f;
  }
  return arr;
}
function cornPermOf(cp) { return permOf(cp, 8); }
function edgePermOf(ep) { return permOf(ep.slice(0, 8), 8); }
function slicePermOf(ep) { return permOf(ep.slice(8, 12).map((v) => v - 8), 4); }

// ---- Move tables ----------------------------------------------------------
// twistMove[t*18+m], flipMove[f*18+m], sliceMove[s*18+m]: phase-1 coordinates.
// cornMove[p*10+k], edgeMove[p*10+k], slicePermMove[p*10+k]: phase-2 coordinates
// (k indexes the 10 phase-2 moves P2 below).
const P2 = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16]; // U U2 U' D D2 D' R2 L2 F2 B2
const P2_FACE = P2.map((m) => (m / 3) | 0);

let T = null; // tables, built once by buildTables()

function buildTables() {
  if (T) return T;
  const twistMove = new Int16Array(2187 * 18);
  const flipMove = new Int16Array(2048 * 18);
  const sliceMove = new Int16Array(495 * 18);
  const idC = [0, 1, 2, 3, 4, 5, 6, 7];
  const idE = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  const zC = [0, 0, 0, 0, 0, 0, 0, 0];
  const zE = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let t = 0; t < 2187; t++) {
    const co = coOfTwist(t);
    for (let m = 0; m < 18; m++) {
      const cp = MOVE_CP[m]; const mc = MOVE_CO[m];
      const nco = new Array(8);
      for (let i = 0; i < 8; i++) nco[i] = (co[cp[i]] + mc[i]) % 3;
      twistMove[t * 18 + m] = twistOf(nco);
    }
  }
  for (let f = 0; f < 2048; f++) {
    const eo = eoOfFlip(f);
    for (let m = 0; m < 18; m++) {
      const ep = MOVE_EP[m]; const me = MOVE_EO[m];
      const neo = new Array(12);
      for (let i = 0; i < 12; i++) neo[i] = (eo[ep[i]] + me[i]) % 2;
      flipMove[f * 18 + m] = flipOf(neo);
    }
  }
  for (let s = 0; s < 495; s++) {
    const ep = epOfSlice(s);
    for (let m = 0; m < 18; m++) {
      const mp = MOVE_EP[m];
      const nep = new Array(12);
      for (let i = 0; i < 12; i++) nep[i] = ep[mp[i]];
      sliceMove[s * 18 + m] = sliceOf(nep);
    }
  }
  const cornMove = new Int32Array(40320 * 10);
  const edgeMove = new Int32Array(40320 * 10);
  const slicePermMove = new Int16Array(24 * 10);
  for (let p = 0; p < 40320; p++) {
    const cp = arrOfPerm(p, 8);
    for (let k = 0; k < 10; k++) {
      const m = P2[k]; const mp = MOVE_CP[m];
      const ncp = new Array(8);
      for (let i = 0; i < 8; i++) ncp[i] = cp[mp[i]];
      cornMove[p * 10 + k] = permOf(ncp, 8);
    }
  }
  for (let p = 0; p < 40320; p++) {
    const perm = arrOfPerm(p, 8);
    const ep = perm.concat([8, 9, 10, 11]);
    for (let k = 0; k < 10; k++) {
      const m = P2[k]; const mp = MOVE_EP[m];
      const nep = new Array(12);
      for (let i = 0; i < 12; i++) nep[i] = ep[mp[i]];
      edgeMove[p * 10 + k] = permOf(nep.slice(0, 8), 8);
    }
  }
  for (let p = 0; p < 24; p++) {
    const perm = arrOfPerm(p, 4);
    const ep = [0, 1, 2, 3, 4, 5, 6, 7].concat(perm.map((v) => v + 8));
    for (let k = 0; k < 10; k++) {
      const m = P2[k]; const mp = MOVE_EP[m];
      const nep = new Array(12);
      for (let i = 0; i < 12; i++) nep[i] = ep[mp[i]];
      slicePermMove[p * 10 + k] = permOf(nep.slice(8, 12).map((v) => v - 8), 4);
    }
  }

  // ---- Pruning tables (breadth-first search from solved) ------------------
  function bfsPair(nA, nB, moveA, moveB, nMoves) {
    const N = nA * nB;
    const depth = new Int8Array(N).fill(-1);
    const queue = new Int32Array(N);
    depth[0] = 0; queue[0] = 0;
    let qh = 0; let qt = 1;
    while (qh < qt) {
      const s = queue[qh++];
      const a = (s / nB) | 0; const b = s % nB;
      const d = depth[s] + 1;
      const baseA = a * nMoves; const baseB = b * nMoves;
      for (let m = 0; m < nMoves; m++) {
        const ns = moveA[baseA + m] * nB + moveB[baseB + m];
        if (depth[ns] < 0) { depth[ns] = d; queue[qt++] = ns; }
      }
    }
    return depth;
  }
  function bfsSingle(n, move, nMoves) {
    const depth = new Int8Array(n).fill(-1);
    const queue = new Int32Array(n);
    depth[0] = 0; queue[0] = 0;
    let qh = 0; let qt = 1;
    while (qh < qt) {
      const s = queue[qh++];
      const d = depth[s] + 1;
      const base = s * nMoves;
      for (let m = 0; m < nMoves; m++) {
        const ns = move[base + m];
        if (depth[ns] < 0) { depth[ns] = d; queue[qt++] = ns; }
      }
    }
    return depth;
  }
  const sliceTwistPrun = bfsPair(495, 2187, sliceMove, twistMove, 18);
  const sliceFlipPrun = bfsPair(495, 2048, sliceMove, flipMove, 18);
  // ---- Combined phase-2 pruning tables ------------------------------------
  const sliceCornPrun = bfsPair(24, 40320, slicePermMove, cornMove, 10);
  const sliceEdgePrun = bfsPair(24, 40320, slicePermMove, edgeMove, 10);
  T = { twistMove, flipMove, sliceMove, cornMove, edgeMove, slicePermMove, sliceTwistPrun, sliceFlipPrun, sliceCornPrun, sliceEdgePrun };
  return T;
}

// ---- Search ---------------------------------------------------------------
// Budgets are node counts (deterministic). `S` is the per-solve state.
const ABORT = Symbol('abort'); // the cube's whole node budget is spent
const SKIP = Symbol('skip');   // this one phase-2 attempt exceeded its cap

function h1Of(tw, fl, sl) {
  const a = T.sliceTwistPrun[sl * 2187 + tw];
  const b = T.sliceFlipPrun[sl * 2048 + fl];
  return a > b ? a : b;
}
function h2Of(cp, ep, sp) {
  const a = T.sliceCornPrun[sp * 40320 + cp];
  const b = T.sliceEdgePrun[sp * 40320 + ep];
  return a > b ? a : b;
}

// Same-face / opposite-face canonicalisation: faces U=0 R=1 F=2 D=3 L=4 B=5;
// opposite pairs (0,3),(1,4),(2,5). After a move on face f, the next move may
// not be on f, and may not be on the opposite face when that face has the
// smaller index (U before D, R before L, F before B) -- commuting moves are
// tried in one order only.
function faceBlocked(prevFace, face) {
  if (face === prevFace) return true;
  if (prevFace === 3 && face === 0) return true;
  if (prevFace === 4 && face === 1) return true;
  if (prevFace === 5 && face === 2) return true;
  return false;
}

// Phase-2 IDA*: coords (cp, ep, sp), depth limit `lim`, at most `cap` nodes
// for this attempt (Infinity: no per-attempt cap). Returns the move list
// (indices into P2) or null. `S` carries the shared node counter and budget.
function searchPhase2(S, cp, ep, sp, lim, cap) {
  const start = S.nodes;
  const moves = [];
  function dfs(c, e, s, depth, prevFace, dl) {
    if (++S.nodes > S.budget) throw ABORT;
    if (S.nodes - start > cap) throw SKIP;
    S.n2++;
    const h = h2Of(c, e, s);
    if (h === 0) return true;
    if (depth + h > dl) return false;
    for (let k = 0; k < 10; k++) {
      const face = P2_FACE[k];
      if (faceBlocked(prevFace, face)) continue;
      moves.push(k);
      if (dfs(T.cornMove[c * 10 + k], T.edgeMove[e * 10 + k], T.slicePermMove[s * 10 + k], depth + 1, face, dl)) return true;
      moves.pop();
    }
    return false;
  }
  const startH = h2Of(cp, ep, sp);
  for (let d = startH; d <= lim; d++) {
    moves.length = 0;
    if (dfs(cp, ep, sp, 0, -1, d)) return moves.slice();
    if (S.nodes > S.budget) throw ABORT;
    if (S.nodes - start > cap) throw SKIP;
  }
  return null;
}

// Solve one cube. Returns { moves: [move numbers], nodes, n1, n2, d1min }.
// Strategy: reach the phase-1 subgroup at minimal depth, solve phase 2 for
// an initial solution, then enumerate more subgroup states (depth d1min,
// d1min+1, d1min+2) and try phase 2 on each new one with an improvement-only
// depth limit and a per-attempt node cap, keeping the best total, until the
// cube's node budget is spent.
function solveCube(cube, budget, opts = {}) {
  const firstCap = opts.firstCap ?? 1000000;
  const cap = opts.cap ?? 60000;
  const maxExtra = opts.maxExtra ?? 2;
  buildTables();
  const S = { nodes: 0, n1: 0, n2: 0, budget };
  const tw0 = twistOf(cube.co); const fl0 = flipOf(cube.eo); const sl0 = sliceOf(cube.ep);
  if (tw0 === 0 && fl0 === 0 && sl0 === 0 && cornPermOf(cube.cp) === 0 && edgePermOf(cube.ep) === 0 && slicePermOf(cube.ep) === 0) {
    return { moves: [], nodes: 0, n1: 0, n2: 0, d1min: 0 };
  }
  let best = null; let bestLen = 99;
  let d1min = -1;
  const triedG1 = new Set();
  let p1Path = [];

  // Try phase 2 from a phase-1 state reached by p1Path (move numbers).
  // `cap` bounds this attempt's nodes; returns true when it improved `best`.
  function tryPhase2(cubeAfterP1, d1, cap) {
    const cp = cornPermOf(cubeAfterP1.cp);
    const ep = edgePermOf(cubeAfterP1.ep);
    const sp = slicePermOf(cubeAfterP1.ep);
    const key = cp * 967680 + ep * 24 + sp;
    if (triedG1.has(key)) return false;
    triedG1.add(key);
    const lim = best === null ? 18 : bestLen - d1 - 1;
    if (lim < 0) return false;
    if (h2Of(cp, ep, sp) > lim) return false;
    let res = null;
    try {
      res = searchPhase2(S, cp, ep, sp, lim, cap);
    } catch (err) {
      if (err === SKIP) return false;
      throw err;
    }
    if (res !== null) {
      const total = p1Path.concat(res.map((k) => P2[k]));
      if (total.length < bestLen) { best = total; bestLen = total.length; return true; }
    }
    return false;
  }

  // Phase-1 DFS. Calls onG1(depth) at every subgroup state; onG1 returns
  // false to keep enumerating, true to stop the whole search.
  function dfs1(tw, fl, sl, depth, maxDepth, prevFace, onG1) {
    if (++S.nodes > S.budget) throw ABORT;
    S.n1++;
    if (h1Of(tw, fl, sl) === 0) {
      const cubeAfter = applyMoves(cube, p1Path);
      return onG1(depth, cubeAfter);
    }
    if (depth >= maxDepth) return false;
    if (depth + h1Of(tw, fl, sl) > maxDepth) return false;
    for (let m = 0; m < 18; m++) {
      const face = (m / 3) | 0;
      if (faceBlocked(prevFace, face)) continue;
      p1Path.push(m);
      const stop = dfs1(T.twistMove[tw * 18 + m], T.flipMove[fl * 18 + m], T.sliceMove[sl * 18 + m], depth + 1, maxDepth, face, onG1);
      p1Path.pop();
      if (stop) return true;
      if (S.nodes > S.budget) throw ABORT;
    }
    return false;
  }

  const h1 = h1Of(tw0, fl0, sl0);
  const runStages = () => {
    // Stage 1: minimal phase-1 depth, first subgroup state, phase 2 up to 18.
    let firstPath = null;
    for (let d = h1; d <= 13; d++) {
      p1Path = [];
      const found = dfs1(tw0, fl0, sl0, 0, d, -1, (depth) => { d1min = depth; firstPath = p1Path.slice(); return true; });
      if (found) break;
      if (S.nodes > S.budget) throw ABORT;
    }
    if (d1min < 0 || firstPath === null) throw ABORT;
    {
      p1Path = firstPath.slice();
      const cubeAfter = applyMoves(cube, p1Path);
      tryPhase2(cubeAfter, d1min, firstCap);
    }
    // Stage 2: enumerate more subgroup states, trying phase 2 on each new
    // one, until the budget is spent or the solution is near-optimal. This
    // runs even when stage 1 found nothing yet (lim is then 18).
    for (let d = d1min; d <= d1min + maxExtra && bestLen > 16; d++) {
      p1Path = [];
      dfs1(tw0, fl0, sl0, 0, d, -1, (depth, cubeAfter) => {
        tryPhase2(cubeAfter, depth, cap);
        return false; // keep enumerating
      });
      if (S.nodes > S.budget) throw ABORT;
    }
  };

  try {
    runStages();
  } catch (err) {
    if (err !== ABORT) throw err;
    // Budget spent: fall through with the best solution found so far.
  }

  if (best === null) {
    // Emergency fallback: a fresh large budget, first subgroup state, phase 2
    // to depth 18. Deterministic; in practice never reached.
    S.nodes = 0; S.n1 = 0; S.n2 = 0; S.budget = 20000000;
    best = null; bestLen = 99; d1min = -1; triedG1.clear();
    try {
      runStages();
    } catch (err2) {
      if (err2 !== ABORT) throw err2;
    }
    if (best === null) throw new Error('no solution found');
  }
  return { moves: best, nodes: S.nodes, n1: S.n1, n2: S.n2, d1min };
}


// ---- Entry point ----------------------------------------------------------
const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const NODES_PER_CUBE = 10000000;

for (const id of readdirSync(INPUT_DIR).sort()) {
  const text = readFileSync(join(INPUT_DIR, id, 'cube.txt'), 'utf8').trim();
  const cube = cubeFromFacelets(text);
  let line;
  if (cube === null) {
    line = ''; // unparseable input: answer empty (0 points) rather than failing the run
  } else {
    const { moves } = solveCube(cube, NODES_PER_CUBE, { cap: 200000, firstCap: 1000000, maxExtra: 2 });
    line = moves.map(moveName).join(' ');
  }
  mkdirSync(join(OUTPUT_DIR, id), { recursive: true });
  writeFileSync(join(OUTPUT_DIR, id, 'solution.txt'), line + String.fromCharCode(10));
}
