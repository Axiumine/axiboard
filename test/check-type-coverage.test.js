// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/check-type-coverage.ts: the type-coverage floors. type-coverage is a stub that prints canned counts per project.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { argsOf, cli, collect, collectThrowing, copyScripts, loadScript, nodeOptionsOf, perProjectTool, put, read, tempDir } = require('../testing/gate-fixtures');

const load = () => loadScript('check-type-coverage.ts');
const BASELINE = '.type-coverage-baseline.json';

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

const floors = (dir) => JSON.parse(read(dir, BASELINE)).floors;

test('floor2 cuts a percentage to two decimals and never rounds up', async () => {
  const { floor2 } = await load();
  assert.equal(floor2(100), 100);
  assert.equal(floor2(99.999), 99.99);
  assert.equal(floor2(99.994), 99.99);
  assert.equal(floor2(33.3333), 33.33);
  assert.equal(floor2(0), 0);
});

test('compare marks each project ok, better than its floor or BELOW it, and defaults a floor to the target', async () => {
  const { compare } = await load();
  const current = { a: 100, b: 98.5, c: 97, d: 90 };
  const verdict = compare(current, { a: 100, b: 98, c: 97.5 });
  assert.deepEqual(verdict.lines, [
    'a: 100.00% (floor 100.00%, target 100%) ok',
    'b: 98.50% (floor 98.00%, target 100%) better (run --update-baseline to raise the floor)',
    'c: 97.00% (floor 97.50%, target 100%) BELOW',
    'd: 90.00% (floor 100.00%, target 100%) BELOW',
  ]);
  assert.equal(verdict.below, true);
  assert.equal(compare({ a: 100, b: 98 }, { a: 100, b: 98 }).below, false);
  assert.deepEqual(compare({}, {}), { lines: [], below: false });
});

test('main measures every project, strictly, in the root, and --init writes today\'s values as floors', async (t) => {
  const { main } = await load();
  const { PROJECTS } = await loadScript('check-strict-types.ts');
  const dir = await root(t, {
    'tsconfig.json': { stdout: counts(995, 1000) },
    'tsconfig.common.json': { stdout: counts(0, 0) },
    'tsconfig.preload.json': { stdout: counts(1, 3) },
  });
  const run = collect();
  assert.equal(await main(['--init'], run.io, dir), 0);
  assert.deepEqual(run.err, []);
  assert.deepEqual(run.out, [
    'tsconfig.json: 99.50% (floor 99.50%, target 100%) ok',
    'tsconfig.common.json: 100.00% (floor 100.00%, target 100%) ok',
    'tsconfig.preload.json: 33.33% (floor 33.33%, target 100%) ok',
    'tsconfig.renderer.json: 100.00% (floor 100.00%, target 100%) ok',
    'tsconfig.scripts.json: 100.00% (floor 100.00%, target 100%) ok',
    'shared/tsconfig.json: 100.00% (floor 100.00%, target 100%) ok',
    'e2e/tsconfig.json: 100.00% (floor 100.00%, target 100%) ok',
    'type coverage: .type-coverage-baseline.json written',
  ]);
  assert.deepEqual(JSON.parse(read(dir, BASELINE)), {
    version: 1,
    target: 100,
    floors: {
      'tsconfig.json': 99.5,
      'tsconfig.common.json': 100,
      'tsconfig.preload.json': 33.33,
      'tsconfig.renderer.json': 100,
      'tsconfig.scripts.json': 100,
      'shared/tsconfig.json': 100,
      'e2e/tsconfig.json': 100,
    },
  });
  const tool = path.join(dir, 'node_modules/.bin/type-coverage');
  for (const project of PROJECTS) assert.deepEqual(argsOf(tool, project), [fs.realpathSync(dir), '-p', project, '--strict', '--json-output']);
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

test('main --init needs --force to replace a baseline, and then writes today\'s values even when they are lower', async (t) => {
  const { main } = await load();
  const dir = await root(t, { 'tsconfig.json': { stdout: counts(9, 10) } });
  put(dir, BASELINE, JSON.stringify({ version: 1, target: 100, floors: { 'tsconfig.json': 99 } }));
  const refused = collect();
  assert.equal(await main(['--init'], refused.io, dir), 2);
  assert.deepEqual(refused.err, ['type coverage: .type-coverage-baseline.json exists: use --force to overwrite']);
  assert.equal(floors(dir)['tsconfig.json'], 99);

  const forced = collect();
  assert.equal(await main(['--init', '--force'], forced.io, dir), 0);
  assert.equal(floors(dir)['tsconfig.json'], 90);
});

test('main checks each project against its floor: ok, and better is told but not written', async (t) => {
  const { main } = await load();
  const dir = await root(t, { 'tsconfig.json': { stdout: counts(995, 1000) } });
  put(dir, BASELINE, JSON.stringify({ version: 1, target: 100, floors: { 'tsconfig.json': 99 } }));
  const run = collect();
  assert.equal(await main([], run.io, dir), 0);
  assert.deepEqual(run.err, []);
  assert.equal(run.out[0], 'tsconfig.json: 99.50% (floor 99.00%, target 100%) better (run --update-baseline to raise the floor)');
  const { PROJECTS } = await loadScript('check-strict-types.ts');
  assert.equal(run.out.length, PROJECTS.length);
  assert.equal(floors(dir)['tsconfig.json'], 99);
});

test('main fails for a project below its floor, or below the target when it has no floor', async (t) => {
  const { main } = await load();
  const dir = await root(t, { 'tsconfig.json': { stdout: counts(98, 100) }, 'shared/tsconfig.json': { stdout: counts(1, 2) } });
  put(dir, BASELINE, JSON.stringify({ version: 1, target: 100, floors: { 'tsconfig.json': 99 } }));
  const run = collect();
  assert.equal(await main([], run.io, dir), 1);
  assert.deepEqual(run.out, []);
  assert.equal(run.err.length, 8);
  assert.equal(run.err[0], 'tsconfig.json: 98.00% (floor 99.00%, target 100%) BELOW');
  assert.equal(run.err[5], 'shared/tsconfig.json: 50.00% (floor 100.00%, target 100%) BELOW');
  assert.equal(run.err[7], 'type coverage FAILED: a project is below its floor. Run npx type-coverage -p <tsconfig> --strict --detail.');
});

test('main with no baseline holds every project to the target', async (t) => {
  const { main } = await load();
  const ok = collect();
  assert.equal(await main([], ok.io, await root(t)), 0);
  const below = collect();
  assert.equal(await main([], below.io, await root(t, { 'tsconfig.json': { stdout: counts(1, 2) } })), 1);
});

test('main --update-baseline raises the floors to today\'s values and never lowers one', async (t) => {
  const { main } = await load();
  const dir = await root(t, { 'tsconfig.json': { stdout: counts(995, 1000) }, 'tsconfig.common.json': { stdout: counts(97, 100) } });
  put(dir, BASELINE, JSON.stringify({ version: 1, target: 100, floors: { 'tsconfig.json': 99, 'tsconfig.common.json': 97 } }));
  const run = collect();
  assert.equal(await main(['--update-baseline'], run.io, dir), 0);
  assert.equal(run.out.at(-1), 'type coverage: .type-coverage-baseline.json written');
  assert.deepEqual(floors(dir), {
    'tsconfig.json': 99.5,
    'tsconfig.common.json': 97,
    'tsconfig.preload.json': 100,
    'tsconfig.renderer.json': 100,
    'tsconfig.scripts.json': 100,
    'shared/tsconfig.json': 100,
    'e2e/tsconfig.json': 100,
  });
});

test('main --update-baseline does not write while a project is below its floor', async (t) => {
  const { main } = await load();
  const dir = await root(t, { 'tsconfig.json': { stdout: counts(90, 100) } });
  const before = JSON.stringify({ version: 1, target: 100, floors: { 'tsconfig.json': 99 } });
  put(dir, BASELINE, before);
  const run = collect();
  assert.equal(await main(['--update-baseline'], run.io, dir), 1);
  assert.equal(read(dir, BASELINE), before);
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

test('main exits 2 when the baseline is not one', async (t) => {
  const { main } = await load();
  const dir = await root(t);
  for (const text of ['{}', '{"floors":null}', '{"floors":{"tsconfig.json":"99"}}', '[]', 'null']) {
    put(dir, BASELINE, text);
    const run = collect();
    assert.equal(await main([], run.io, dir), 2, text);
    assert.equal(run.err.length, 1);
    assert.match(run.err[0], /^type coverage: /);
  }
  put(dir, BASELINE, '{}');
  const run = collect();
  await main([], run.io, dir);
  assert.deepEqual(run.err, ['type coverage: .type-coverage-baseline.json is not a valid type-coverage baseline']);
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

test('the command line, in a root of its own: --init, then a check, then a drop below the floor fails', async (t) => {
  const dir = copyScripts(t, ['check-type-coverage.ts', 'check-strict-types.ts', 'gates/ratchet.ts']);
  const { PROJECTS } = await loadScript('check-strict-types.ts');
  const tool = (stdout) => perProjectTool(dir, 'node_modules/.bin/type-coverage', Object.fromEntries(PROJECTS.map((project) => [project, { stdout }])));
  const options = { from: dir, cwd: dir };

  tool(counts(99, 100));
  const init = cli('check-type-coverage.ts', ['--init'], options);
  assert.equal(init.status, 0, init.stderr);
  assert.match(init.stdout, /^tsconfig\.json: 99\.00% \(floor 99\.00%, target 100%\) ok\n/);
  assert.match(init.stdout, /type coverage: \.type-coverage-baseline\.json written\n$/);
  const ok = cli('check-type-coverage.ts', [], options);
  assert.equal(ok.status, 0, ok.stderr);

  tool(counts(98, 100));
  const bad = cli('check-type-coverage.ts', [], options);
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /tsconfig\.json: 98\.00% \(floor 99\.00%, target 100%\) BELOW\n/);
  assert.match(bad.stderr, /type coverage FAILED/);
});
