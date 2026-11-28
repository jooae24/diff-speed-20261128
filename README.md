# Diff two texts faster — makefun-diff drop-in

A faster drop-in for makefun-diff 1.0.0: `solve.js` returns exactly the same patch
for every input, ~2.7x faster than the house baseline on the practice set
(median 1068 ms vs 2895 ms for the 4-case set, whole `main.ts` runs).

How: the same Myers greedy search the house rule states (common prefix/suffix,
furthest-into-old on each diagonal, deletion winning a tie, no edge pruning,
every equal run followed to its end), but lines are interned to integer ids once
and the search runs on flat `Int32Array` V rows with no object allocated per
step; the edit script is recovered by backtracking the stored V rows with the
same decision rule, so the script is exactly the baseline's.

Local check: 4/4 practice cases byte-identical to the reference, plus 3000
random fuzz cases (empty texts, CRLF, bare final lines, repeated lines, swaps)
all identical to makefun-diff 1.0.0. Two runs write byte-identical answers.

Run: `node main.ts` reads `/input/cases.json` (or `MAKEFUN_INPUT_DIR`) and
writes `/output/answers.json` (or `MAKEFUN_OUTPUT_DIR`). Node 22, no
dependencies, nothing installed.
