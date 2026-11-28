// A faster drop-in for makefun-diff 1.0.0 (MIT): the same patch, byte for byte, for
// every input. Written from the rule stated in the house baseline's index.js header
// (makefun-diff 1.0.0, derived from jsdiff 9.0.0): lines cut after every "\n", common
// prefix then common suffix kept, Myers's greedy search between them keeping on each
// diagonal the path furthest into the old text, deletion winning a tie, no edge
// pruning, every equal run followed as far as it goes, first path to both ends wins.
//
// Speed comes from representation, not from a different algorithm: lines are interned
// to integer ids once, the search runs on Int32Arrays with no object allocated per
// step, and the edit script is recovered by backtracking the stored V rows with the
// same decision rule the forward search used, so the script is exactly the baseline's.

const FORMAT = 'makefun-diff/1';
const CONTEXT = 3;
const KEEP = '=';
const DELETE = '-';
const INSERT = '+';

/** A text's lines, each with its "\n" (the last one without, when the text ends bare). */
function tokenize(text) {
  const lines = [];
  let start = 0;
  for (;;) {
    const nl = text.indexOf('\n', start);
    if (nl === -1) {
      if (start < text.length) lines.push(text.slice(start));
      return lines;
    }
    lines.push(text.slice(start, nl + 1));
    start = nl + 1;
  }
}

/**
 * The middle runs of the edit script of the id slices a[a0, a1) into b[b0, b1):
 * [{ kind, count }] in order. Myers's greedy forward search with the house rule,
 * V rows stored flat (row d starts at d*d, diagonal k at d*d + k + d), then a
 * backtrack that re-applies the forward decision at every step.
 *
 * No diagonal is ever empty: at step d each diagonal k in [-d, d] has a path, since
 * its two candidates cannot both be blocked at once (one blocked at the old end and
 * the other at the new end would need N - k + 1 <= M and M + k + 1 <= N, i.e. 2 <= 0),
 * so no sentinel and no per-row fill is needed; only the ends can block a move.
 */
function editRuns(a, a0, a1, b, b0, b1) {
  const N = a1 - a0;
  const M = b1 - b0;
  if (N === 0 && M === 0) return [];
  // V history, grown by doubling; row d needs (d + 1)^2 entries in total.
  let V = new Int32Array(1 << 24);
  const ensure = (need) => {
    if (need <= V.length) return;
    let cap = V.length;
    while (cap < need) cap *= 2;
    const nv = new Int32Array(cap);
    nv.set(V);
    V = nv;
  };
  // d = 0: the initial snake from (-1, -1).
  let x = 0;
  let y = 0;
  while (x < N && y < M && a[a0 + x] === b[b0 + y]) {
    x++;
    y++;
  }
  V[0] = x - 1;
  if (x >= N && y >= M) return x === 0 ? [] : [{ kind: KEEP, count: x }];
  const kStar = N - M;
  let D = -1;
  let kFinal = 0;
  for (let d = 1; d <= N + M; d++) {
    ensure((d + 1) * (d + 1));
    const row = d * d;
    const prev = (d - 1) * (d - 1);
    let done = false;
    // Running indices: current row at row + k + d, previous row's k - 1 at
    // prev + k + d - 2 and k + 1 at prev + k + d; each steps by 2 with k.
    // The edges have only one candidate each (k = -d: insertion only; k = d:
    // deletion only); the interior has both.
    let ic = row;
    let im = prev - 2;
    let ip = prev;
    for (let k = -d; k <= d; k += 2, ic += 2, im += 2, ip += 2) {
      const vd1 = k === -d ? N - 1 : V[im];
      const vp1 = k === d ? M + k : V[ip];
      const canR = vd1 + 1 < N;
      const canA = vp1 - k < M;
      if (!canR && !canA) {
        V[ic] = -2;
        continue;
      }
      const byDel = canR ? vd1 + 1 : -2;
      const byIns = canA ? vp1 : -2;
      // Deletion wins a tie, exactly as the house rule states.
      let X = (byDel >= byIns ? vd1 + 1 : vp1) + 1;
      let Y = X - k;
      const aa = a0;
      const bb = b0;
      while (X < N && Y < M && a[aa + X] === b[bb + Y]) {
        X++;
        Y++;
      }
      V[ic] = X - 1;
      // Only diagonal kStar can reach both ends.
      if (k === kStar && X >= N) {
        D = d;
        kFinal = k;
        done = true;
        break;
      }
    }
    if (done) break;
  }
  if (D === -1) throw new Error('makefun-diff: the search ended without reaching both ends');
  // Backtrack: for d = D .. 1, the edit and the snake after it, then the d = 0 snake.
  const edits = new Array(D);
  let k = kFinal;
  for (let d = D; d >= 1; d--) {
    const row = d * d;
    const prev = (d - 1) * (d - 1);
    const xx = V[row + k + d];
    const vd1 = k - 1 < -(d - 1) || k - 1 > d - 1 ? -2 : V[prev + (k - 1) + (d - 1)];
    const vp1 = k + 1 < -(d - 1) || k + 1 > d - 1 ? -2 : V[prev + (k + 1) + (d - 1)];
    const canR = vd1 !== -2 && vd1 + 1 < N;
    const canA = vp1 !== -2 && vp1 - k < M;
    const byDel = canR ? vd1 + 1 : -2;
    const byIns = canA ? vp1 : -2;
    let xEdit;
    let isDel;
    if (byDel >= byIns) {
      xEdit = vd1 + 1;
      isDel = true;
      k = k - 1;
    } else {
      xEdit = vp1;
      isDel = false;
      k = k + 1;
    }
    edits[D - d] = { isDel, keeps: xx - xEdit };
  }
  const runs = [];
  const initKeeps = V[0] + 1;
  if (initKeeps > 0) runs.push({ kind: KEEP, count: initKeeps });
  for (let i = D - 1; i >= 0; i--) {
    const e = edits[i];
    const kind = e.isDel ? DELETE : INSERT;
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === kind) last.count++;
    else runs.push({ kind, count: 1 });
    if (e.keeps > 0) runs.push({ kind: KEEP, count: e.keeps });
  }
  return runs;
}

/** A line as the patch writes it: its op, the line, a newline, "%" when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? `${op}${line}` : `${op}${line}\n%\n`;
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const aLines = tokenize(input.old);
  const bLines = tokenize(input.new);
  const n = aLines.length;
  const m = bLines.length;
  // Intern lines to ids once; equality of ids is equality of lines.
  const ids = new Map();
  const a = new Int32Array(n);
  const b = new Int32Array(m);
  for (let i = 0; i < n; i++) {
    const line = aLines[i];
    let id = ids.get(line);
    if (id === undefined) {
      id = ids.size;
      ids.set(line, id);
    }
    a[i] = id;
  }
  for (let i = 0; i < m; i++) {
    const line = bLines[i];
    let id = ids.get(line);
    if (id === undefined) {
      id = ids.size;
      ids.set(line, id);
    }
    b[i] = id;
  }
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...editRuns(a, prefix, n - suffix, b, prefix, m - suffix));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs, the hunks and the patch text: the house rule, unchanged.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written(KEEP, aLines[at]));
      for (let i = 0; i < c.dels; i++) out.push(written(DELETE, aLines[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written(INSERT, bLines[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written(KEEP, aLines[at]));
  }
  return out.join('');
}
