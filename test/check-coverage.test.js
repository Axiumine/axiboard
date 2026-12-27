// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/check-coverage.ts: every file at 100%, read from canned c8 and vitest summaries.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { cli, collect, collectThrowing, copyScripts, loadScript, put, tempDir } = require('../testing/gate-fixtures');

const load = () => loadScript('check-coverage.ts');
const FULL = [10, 10];

/** The summary of one file: `[covered, total]` of lines, branches and functions. */
const cov = (lines, branches = FULL, functions = FULL) => ({
  lines: { total: lines[1], covered: lines[0] },
  branches: { total: branches[1], covered: branches[0] },
  functions: { total: functions[1], covered: functions[0] },
});

/** A root with the two summaries; each maps a file (from the root) to its `cov` entry. */
function root(t, node = {}, vitest = {}) {
  const dir = tempDir(t);
  const write = (name, files) => {
    const summary = { total: cov([1, 2]) };
    for (const [file, entry] of Object.entries(files)) summary[path.join(dir, file)] = entry;
    put(dir, `coverage/${name}/coverage-summary.json`, JSON.stringify(summary));
  };
  write('node', node);
  write('vitest', vitest);
  return dir;
}

const misses = (lines, branches, functions) => ({ lines, branches, functions });

test('missed is what a metric leaves uncovered, never below 0', async () => {
  const { missed } = await load();
  assert.equal(missed({ total: 0, covered: 0 }), 0);
  assert.equal(missed({ total: 10, covered: 10 }), 0);
  assert.equal(missed({ total: 3, covered: 1 }), 2);
  assert.equal(missed({ total: 2, covered: 3 }), 0);
});

test('mergeSummaries takes the fewest misses of each metric over the summaries, by path from the root, sorted', async () => {
  const { mergeSummaries } = await load();
  const node = {
    total: cov([1, 2]),
    '/r/src/b.ts': cov([5, 10], [10, 10], [1, 10]),
    '/r/src/a.ts': cov([10, 10], [0, 10], FULL),
    '/r/only-node.ts': cov([1, 4]),
  };
  const vitest = { '/r/src/b.ts': cov([8, 10], [2, 10], [9, 10]), '/r/src\\win.ts': cov([4, 10]), '/r/Z.ts': cov([10, 10]) };
  assert.deepEqual(mergeSummaries('/r', [node, vitest]), {
    'Z.ts': misses(0, 0, 0),
    'only-node.ts': misses(3, 0, 0),
    'src/a.ts': misses(0, 10, 0),
    'src/b.ts': misses(2, 0, 1),
    'src/win.ts': misses(6, 0, 0),
  });
  assert.deepEqual(mergeSummaries('/r', []), {});
  assert.deepEqual(mergeSummaries('/r', [{ total: cov([1, 2]) }]), {});
});

test('a total that moves between runs with the same misses is the same coverage', async () => {
  const { mergeSummaries } = await load();
  const run1 = mergeSummaries('/r', [{ '/r/a.ts': cov(FULL, [52, 60], [11, 12]) }]);
  const run2 = mergeSummaries('/r', [{ '/r/a.ts': cov(FULL, [50, 58], [11, 12]) }]);
  assert.deepEqual(run1, run2);
});

test('main exits 2 when a summary is missing, and names it', async (t) => {
  const { main } = await load();
  const dir = tempDir(t);
  const none = collect();
  assert.equal(main([], none.io, dir), 2);
  assert.deepEqual(none.err, ['coverage: coverage/node/coverage-summary.json is missing: run npm run test:coverage first']);

  put(dir, 'coverage/node/coverage-summary.json', JSON.stringify({ total: cov([1, 2]) }));
  const half = collect();
  assert.equal(main([], half.io, dir), 2);
  assert.deepEqual(half.err, ['coverage: coverage/vitest/coverage-summary.json is missing: run npm run test:coverage first']);

  put(dir, 'coverage/vitest/coverage-summary.json', '{');
  const broken = collect();
  assert.equal(main([], broken.io, dir), 2);
  assert.match(broken.err[0], /^coverage: /);
});

test('main exits 2 for an argument it does not know', async () => {
  const { main } = await load();
  const run = collect();
  assert.equal(main(['--nope'], run.io, '/nonexistent'), 2);
  assert.deepEqual(run.err, ['coverage: unknown argument: --nope']);
});

test('main passes when every file is at 100%, even with no file at all', async (t) => {
  const { main } = await load();
  const full = collect();
  assert.equal(main([], full.io, root(t, { 'src/a.ts': cov(FULL) }, { 'src/b.ts': cov(FULL) })), 0);
  assert.deepEqual(full.out, ['coverage ok: 2 files, every one at 100% lines, branches and functions']);
  assert.deepEqual(full.err, []);
  const none = collect();
  assert.equal(main([], none.io, root(t)), 0);
  assert.deepEqual(none.out, ['coverage ok: 0 files, every one at 100% lines, branches and functions']);
});

test('main fails for every file below 100% and says where the reports are', async (t) => {
  const { main } = await load();
  const dir = root(t, { 'src/a.ts': cov([5, 10]), 'src/ok.ts': cov(FULL), 'src/b.ts': cov(FULL, [1, 2], [3, 4]) });
  const run = collect();
  assert.equal(main([], run.io, dir), 1);
  assert.deepEqual(run.out, []);
  assert.deepEqual(run.err, ['BELOW src/a.ts: uncovered lines 5, branches 0, functions 0', 'BELOW src/b.ts: uncovered lines 0, branches 1, functions 1', 'coverage FAILED: 2 file(s) below 100% (see above). coverage/ has the reports.']);
});

test('main exits 2 when something throws a value that is not an Error', async (t) => {
  const { main } = await load();
  const { io, err } = collectThrowing('plain text');
  assert.equal(main([], io, root(t)), 2);
  assert.deepEqual(err, ['coverage: plain text']);
});

test('the command line of the repository exits 2 with a message for an argument it does not know', () => {
  const run = cli('check-coverage.ts', ['--nope']);
  assert.equal(run.status, 2);
  assert.equal(run.stderr, 'coverage: unknown argument: --nope\n');
});

test('the command line, in a root of its own: a check, then a file that drops fails', (t) => {
  const dir = copyScripts(t, ['check-coverage.ts', 'gates/ratchet.ts']);
  const summary = (files) => JSON.stringify({ total: cov([1, 2]), ...Object.fromEntries(Object.entries(files).map(([file, entry]) => [path.join(dir, file), entry])) });
  const write = (files) => {
    put(dir, 'coverage/node/coverage-summary.json', summary(files));
    put(dir, 'coverage/vitest/coverage-summary.json', summary({}));
  };
  const options = { from: dir, cwd: dir };

  write({ 'src/a.ts': cov(FULL) });
  const ok = cli('check-coverage.ts', [], options);
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /^coverage ok: 1 files, every one at 100%/);

  write({ 'src/a.ts': cov([4, 10]) });
  const bad = cli('check-coverage.ts', [], options);
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /^BELOW src\/a\.ts: uncovered lines 6,/);
  assert.match(bad.stderr, /coverage FAILED/);
});

/** A file of coverage-final.json: whether it ran, its branches (`[count, line]`) and its functions (`[name, count, line]`, line 10 by default). */
function detail({ ran = true, branches = [], functions = [] } = {}) {
  return {
    s: { 0: ran ? 1 : 0 },
    b: Object.fromEntries(branches.map(([count], i) => [String(i), [count]])),
    branchMap: Object.fromEntries(branches.map(([, line], i) => [String(i), { locations: [{ start: { line } }] }])),
    f: Object.fromEntries(functions.map(([, count], i) => [String(i), count])),
    fnMap: Object.fromEntries(functions.map(([name, , line = 10], i) => [String(i), { name, loc: { start: { line } } }])),
  };
}

/** Writes coverage/node/coverage-final.json: each file (from the root) to its `detail`. */
function writeDetail(dir, files) {
  put(dir, 'coverage/node/coverage-final.json', JSON.stringify(Object.fromEntries(Object.entries(files).map(([file, value]) => [path.join(dir, file), value]))));
}

test('loaderNoise counts, in a file that ran, the branches at line 1 and the loader helpers that did not run', async (t) => {
  const { loaderNoise } = await load();
  const dir = tempDir(t);
  assert.deepEqual([...loaderNoise(dir)], [], 'no coverage-final.json, no noise');
  writeDetail(dir, {
    'src/a.ts': detail({
      branches: [
        [0, 1],
        [0, 1],
        [3, 1],
        [0, 40],
      ],
      functions: [
        ['__copyProps', 0],
        ['__toESM', 0],
        ['__export', 2],
        ['own', 0],
        ['get', 0, 1],
        ['get', 0, 12],
        ['get', 5, 1],
      ],
    }),
    'src/never.ts': detail({ ran: false, branches: [[0, 1]], functions: [['__copyProps', 0]] }),
  });
  assert.deepEqual([...loaderNoise(dir)], [[path.join(dir, 'src/a.ts'), misses(0, 2, 3)]], "a `get` at line 1 that never ran is the loader's; a `get` of the source, or one that ran, is not");
});

test('loaderNoise also counts what the helpers are mapped to at the first import of a file with no export statement', async (t) => {
  const { loaderNoise } = await load();
  const dir = tempDir(t);
  put(dir, 'src/b.ts', "const x = 1;\nimport fs from 'node:fs';\nexport {};\n");
  writeDetail(dir, {
    'src/b.ts': detail({
      branches: [
        [0, 2],
        [0, 2],
        [0, 2],
        [0, 3],
        [7, 2],
      ],
      functions: [
        ['get', 0, 2],
        ['get', 0, 3],
        ['own', 0, 2],
      ],
    }),
    'src/gone.ts': detail({ branches: [[0, 2]], functions: [['get', 0, 2]] }),
  });
  assert.deepEqual(
    [...loaderNoise(dir)],
    [
      [path.join(dir, 'src/b.ts'), misses(0, 3, 1)],
      [path.join(dir, 'src/gone.ts'), misses(0, 0, 0)],
    ],
    "an import line is the helpers'; line 3 and a source that is gone are not",
  );
});

test('loaderNoise skips what a damaged file leaves out: a branch with no place, a count with no location, a function with no name', async (t) => {
  const { loaderNoise } = await load();
  const dir = tempDir(t);
  writeDetail(dir, {
    'src/a.ts': {
      s: { 0: 1 },
      b: { 0: [0], 1: [0, 0] },
      branchMap: { 1: { locations: [{ start: { line: 1 } }] } },
      f: { 0: 0 },
      fnMap: {},
    },
  });
  assert.deepEqual([...loaderNoise(dir)], [[path.join(dir, 'src/a.ts'), misses(0, 1, 0)]]);
});

test('withoutNoise takes the noise off the totals of the files that ran, and never goes below what is covered', async () => {
  const { withoutNoise } = await load();
  const summary = { total: cov([1, 2]), '/r/a.ts': cov([5, 10], [6, 10], [7, 10]), '/r/b.ts': cov([5, 10], [9, 10], [9, 10]), '/r/c.ts': cov([5, 10]) };
  const noise = new Map([
    ['/r/a.ts', misses(0, 3, 2)],
    ['/r/b.ts', misses(0, 3, 3)],
  ]);
  assert.deepEqual(withoutNoise(summary, noise), {
    total: cov([1, 2]),
    '/r/a.ts': cov([5, 10], [6, 7], [7, 8]),
    '/r/b.ts': cov([5, 10], [9, 9], [9, 9]),
    '/r/c.ts': cov([5, 10]),
  });
});

test('main does not count the loader: a file whose only misses are its helpers is at 100%', async (t) => {
  const { main } = await load();
  const dir = root(t, { 'src/a.ts': cov(FULL, [8, 10], [9, 10]) });
  writeDetail(dir, {
    'src/a.ts': detail({
      branches: [
        [0, 1],
        [0, 1],
      ],
      functions: [['__copyProps', 0]],
    }),
  });
  const run = collect();
  assert.equal(main([], run.io, dir), 0, run.err.join('\n'));
  assert.deepEqual(run.out, ['coverage ok: 1 files, every one at 100% lines, branches and functions']);
});
