// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/check-type-coverage.ts: every project at 100%. type-coverage is a stub that prints canned counts per project.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { argsOf, cli, collect, collectThrowing, copyScripts, loadScript, nodeOptionsOf, perProjectTool, tempDir } = require('../testing/gate-fixtures');

const load = () => loadScript('check-type-coverage.ts');

/** What `type-coverage --json-output` prints for `correct` of `total`. */
const counts = (correct, total) => JSON.stringify({ succeeded: true, correctCount: correct, totalCount: total });

/** A root whose type-coverage prints `byProject[project]` (text) for the projects it names and 100% for the others. */
async function root(t, byProject = {}) {
  const { PROJECTS } = await loadScript('check-strict-types.ts');
  const dir = tempDir(t);
  const full = Object.fromEntries(PROJECTS.map((project) => [project, { stdout: counts(10, 10) }]));
  perProjectTool(dir, 'node_modules/.bin/type-coverage', { ...full, ...byProject });
  return dir;
}

test('floor2 cuts a percentage to two decimals and never rounds up', async () => {
  const { floor2 } = await load();
  assert.equal(floor2(100), 100);
  assert.equal(floor2(99.999), 99.99);
  assert.equal(floor2(99.994), 99.99);
  assert.equal(floor2(33.3333), 33.33);
  assert.equal(floor2(0), 0);
});

test('report marks each project ok or BELOW the target, and a count that is not a number is below', async () => {
  const { report } = await load();
  const verdict = report({ a: 100, b: 99.99, c: Number.NaN });
  assert.deepEqual(verdict.lines, ['a: 100.00% (target 100%) ok', 'b: 99.99% (target 100%) BELOW', 'c: NaN% (target 100%) BELOW']);
  assert.equal(verdict.below, true);
  assert.equal(report({ a: 100 }).below, false);
  assert.deepEqual(report({}), { lines: [], below: false });
});

test('main measures every project, strictly, in the root, and passes when each is at 100%', async (t) => {
  const { main } = await load();
  const { PROJECTS } = await loadScript('check-strict-types.ts');
  const dir = await root(t, { 'tsconfig.common.json': { stdout: counts(0, 0) } });
  const run = collect();
  assert.equal(await main([], run.io, dir), 0);
  assert.deepEqual(run.err, []);
  assert.deepEqual(
    run.out,
    PROJECTS.map((project) => `${project}: 100.00% (target 100%) ok`),
  );
  const tool = path.join(dir, 'node_modules/.bin/type-coverage');
  for (const project of PROJECTS) assert.deepEqual(argsOf(tool, project), [fs.realpathSync(dir), '-p', project, '--strict', '--detail', '--json-output']);
});

test('main fails for a project below 100%, however little, and lists every project', async (t) => {
  const { main } = await load();
  const { PROJECTS } = await loadScript('check-strict-types.ts');
  const dir = await root(t, { 'tsconfig.json': { stdout: counts(999999, 1000000) }, 'shared/tsconfig.json': { stdout: counts(1, 2) } });
  const run = collect();
  assert.equal(await main([], run.io, dir), 1);
  assert.deepEqual(run.out, []);
  assert.equal(run.err.length, PROJECTS.length + 1);
  assert.equal(run.err[0], 'tsconfig.json: 99.99% (target 100%) BELOW');
  assert.equal(run.err[5], 'shared/tsconfig.json: 50.00% (target 100%) BELOW');
  assert.equal(run.err.at(-1), 'type coverage FAILED: a project is below 100%. Run npx type-coverage -p <tsconfig> --strict --detail.');
});

test('main says where a name has no type, once for a file that two projects hold', async (t) => {
  const { main } = await load();
  const dir = tempDir(t);
  const at = { filePath: path.join(dir, 'shared/src/a.ts'), line: 4, character: 2, text: 'list' };
  const below = { stdout: JSON.stringify({ correctCount: 1, totalCount: 2, details: [at] }) };
  const { PROJECTS } = await loadScript('check-strict-types.ts');
  const full = Object.fromEntries(PROJECTS.map((project) => [project, { stdout: counts(10, 10) }]));
  perProjectTool(dir, 'node_modules/.bin/type-coverage', { ...full, 'tsconfig.json': below, 'shared/tsconfig.json': below });
  const run = collect();
  assert.equal(await main([], run.io, dir), 1);
  assert.deepEqual(run.err.slice(PROJECTS.length, -1), ['shared/src/a.ts:5:3 list']);
});

test('every project is measured with a heap of 4 GB, whatever the default of the computer is, unless NODE_OPTIONS already sets one', async (t) => {
  const { main } = await load();
  const { PROJECTS } = await loadScript('check-strict-types.ts');
  const dir = await root(t);
  const tool = path.join(dir, 'node_modules/.bin/type-coverage');
  const saved = process.env.NODE_OPTIONS;
  t.after(() => {
    if (saved === undefined) delete process.env.NODE_OPTIONS;
    else process.env.NODE_OPTIONS = saved;
  });
  delete process.env.NODE_OPTIONS;
  assert.equal(await main([], collect().io, dir), 0);
  for (const project of PROJECTS) assert.equal(nodeOptionsOf(tool, project), '--max-old-space-size=4096');
  process.env.NODE_OPTIONS = '--max-old-space-size=6144';
  assert.equal(await main([], collect().io, dir), 0);
  for (const project of PROJECTS) assert.equal(nodeOptionsOf(tool, project), '--max-old-space-size=4096 --max-old-space-size=6144', 'the later flag wins');
});

test('main exits 2 for an argument it does not know', async () => {
  const { main } = await load();
  const run = collect();
  assert.equal(await main(['--nope'], run.io, '/nonexistent'), 2);
  assert.deepEqual(run.err, ['type coverage: unknown argument: --nope']);
});

test('main exits 2 when type-coverage does not report, and says what it printed', async (t) => {
  const { main } = await load();
  const dir = await root(t, { 'tsconfig.scripts.json': { stdout: 'Error: cannot read tsconfig\n' } });
  const run = collect();
  assert.equal(await main([], run.io, dir), 2);
  assert.deepEqual(run.err, ['type coverage: type-coverage -p tsconfig.scripts.json did not report: Error: cannot read tsconfig']);
});

test('main exits 2 when type-coverage is not installed', async (t) => {
  const { main } = await load();
  const run = collect();
  assert.equal(await main([], run.io, tempDir(t)), 2);
  assert.equal(run.err.length, 1);
  assert.match(run.err[0], /^type coverage: spawn .*node_modules\/\.bin\/type-coverage ENOENT$/);
});

test('main exits 2 when something throws a value that is not an Error', async (t) => {
  const { main } = await load();
  const dir = await root(t);
  const { io, err } = collectThrowing('plain text');
  assert.equal(await main([], io, dir), 2);
  assert.deepEqual(err, ['type coverage: plain text']);
});

test('the command line of the repository exits 2 with a message for an argument it does not know', () => {
  const run = cli('check-type-coverage.ts', ['--nope']);
  assert.equal(run.status, 2);
  assert.equal(run.stderr, 'type coverage: unknown argument: --nope\n');
});

test('the command line, in a root of its own: a check, then a drop below 100% fails', async (t) => {
  const dir = copyScripts(t, ['check-type-coverage.ts', 'check-strict-types.ts', 'gates/ratchet.ts']);
  const { PROJECTS } = await loadScript('check-strict-types.ts');
  const tool = (stdout) => perProjectTool(dir, 'node_modules/.bin/type-coverage', Object.fromEntries(PROJECTS.map((project) => [project, { stdout }])));
  const options = { from: dir, cwd: dir };

  tool(counts(100, 100));
  const ok = cli('check-type-coverage.ts', [], options);
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /^tsconfig\.json: 100\.00% \(target 100%\) ok\n/);

  tool(counts(98, 100));
  const bad = cli('check-type-coverage.ts', [], options);
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /tsconfig\.json: 98\.00% \(target 100%\) BELOW\n/);
  assert.match(bad.stderr, /type coverage FAILED/);
});
