// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/check-knip.ts: the Knip ratchet. Knip is a stub that prints a canned JSON report.
const test = require('node:test');
const assert = require('node:assert/strict');
const { cannedTool, cli, collect, collectThrowing, copyScripts, loadScript, put, read, tempDir } = require('../testing/gate-fixtures');

const load = () => loadScript('check-knip.ts');
const BASELINE = '.knip-baseline.json';
const KINDS = [
  'files',
  'dependencies',
  'devDependencies',
  'optionalPeerDependencies',
  'unlisted',
  'binaries',
  'unresolved',
  'exports',
  'types',
  'enumMembers',
  'namespaceMembers',
  'catalog',
  'subpaths',
];

const names = (...list) => list.map((name) => ({ name }));
const report = (...issues) => JSON.stringify({ issues });

/** A root whose Knip prints `stdout` (Knip exits 1 when it finds something). */
function root(t, stdout, extra = {}) {
  const dir = tempDir(t);
  cannedTool(dir, 'node_modules/.bin/knip', { stdout, status: 1, ...extra });
  return dir;
}

test('keysOf makes a key of every finding of every kind: file::kind::name', async () => {
  const { keysOf } = await load();
  const issue = { file: 'src/a.ts' };
  for (const kind of KINDS) issue[kind] = names(`${kind}-one`, `${kind}-two`);
  const keys = keysOf({ issues: [issue] });
  assert.equal(keys.length, KINDS.length * 2);
  assert.deepEqual(
    keys,
    KINDS.flatMap((kind) => [`src/a.ts::${kind}::${kind}-one`, `src/a.ts::${kind}::${kind}-two`]),
  );
});

test('keysOf names a group of duplicates by its members, and has no key for a kind that is absent', async () => {
  const { keysOf } = await load();
  const issues = [
    { file: 'src/a.ts', exports: names('x'), duplicates: [names('a', 'b'), names('c', 'd', 'e')] },
    { file: 'src/b.ts', duplicates: [] },
    { file: 'src/c.ts' },
    { file: 'src/d.ts', types: names('T'), unknownKind: names('ignored') },
  ];
  assert.deepEqual(keysOf({ issues }), [
    'src/a.ts::exports::x',
    'src/a.ts::duplicates::a|b',
    'src/a.ts::duplicates::c|d|e',
    'src/d.ts::types::T',
  ]);
  assert.deepEqual(keysOf({ issues: [] }), []);
});

test('main --init writes the findings as counts, and needs --force to replace the baseline', async (t) => {
  const { main } = await load();
  const dir = root(
    t,
    report({ file: 'a.ts', exports: names('x', 'x') }, { file: 'b.ts', files: names('b.ts'), duplicates: [names('p', 'q')] }),
  );
  const first = collect();
  assert.equal(main(['--init'], first.io, dir), 0);
  assert.deepEqual(first.out, ['knip: wrote the baseline with 4 tolerated finding(s)']);
  assert.deepEqual(JSON.parse(read(dir, BASELINE)).counts, {
    'a.ts::exports::x': 2,
    'b.ts::duplicates::p|q': 1,
    'b.ts::files::b.ts': 1,
  });

  const refused = collect();
  assert.equal(main(['--init'], refused.io, dir), 2);
  assert.equal(refused.err.length, 1);
  assert.match(refused.err[0], /^knip: .*\.knip-baseline\.json exists: use --force to overwrite$/);

  const forced = collect();
  assert.equal(main(['--init', '--force'], forced.io, dir), 0);
});

test('main checks Knip against the baseline: ok with a finding it tolerates', async (t) => {
  const { main } = await load();
  const dir = root(t, report({ file: 'a.ts', exports: names('x') }));
  put(dir, BASELINE, JSON.stringify({ version: 1, counts: { 'a.ts::exports::x': 2 } }));
  const run = collect();
  assert.equal(main([], run.io, dir), 0);
  assert.deepEqual(run.err, []);
  assert.deepEqual(run.out, [
    'better: a.ts::exports::x 2 -> 1 (run --update-baseline to lock it in)',
    'knip ok (1 tolerated finding(s) in the baseline)',
  ]);
});

test('main fails on a finding that is not in the baseline, and says how to see it', async (t) => {
  const { main } = await load();
  const dir = root(t, report({ file: 'a.ts', exports: names('x'), unlisted: names('left-pad') }));
  put(dir, BASELINE, JSON.stringify({ version: 1, counts: { 'a.ts::exports::x': 1 } }));
  const run = collect();
  assert.equal(main([], run.io, dir), 1);
  assert.deepEqual(run.err, ['NEW   a.ts::unlisted::left-pad (1)', 'knip FAILED: new or grown findings (see above). Run npx knip to see them.']);
});

test('main --update-baseline lowers the baseline to what Knip finds now', async (t) => {
  const { main } = await load();
  const dir = root(t, report({ file: 'a.ts', exports: names('x') }));
  put(dir, BASELINE, JSON.stringify({ version: 1, counts: { 'a.ts::exports::x': 2, 'gone.ts::files::gone.ts': 1 } }));
  const run = collect();
  assert.equal(main(['--update-baseline'], run.io, dir), 0);
  assert.deepEqual(JSON.parse(read(dir, BASELINE)).counts, { 'a.ts::exports::x': 1 });
});

test('main exits 2 for an argument it does not know', async () => {
  const { main } = await load();
  const run = collect();
  assert.equal(main(['--init', '--bogus'], run.io, '/nonexistent'), 2);
  assert.deepEqual(run.err, ['knip: unknown argument: --bogus']);
});

test('main exits 2 when Knip does not report, and says what it printed', async (t) => {
  const { main } = await load();
  const crashed = root(t, 'Segmentation noise', { stderr: 'knip: out of memory\n', status: 3 });
  const run = collect();
  assert.equal(main([], run.io, crashed), 2);
  assert.deepEqual(run.err, ['knip: knip did not report (exit 3): knip: out of memory']);
});

test('main exits 2 when Knip is not installed', async (t) => {
  const { main } = await load();
  const dir = tempDir(t);
  const run = collect();
  assert.equal(main([], run.io, dir), 2);
  assert.equal(run.err.length, 1);
  assert.match(run.err[0], /^knip: spawnSync .*node_modules\/\.bin\/knip ENOENT$/);
});

test('main exits 2 when the baseline is not one, or when something throws a value that is not an Error', async (t) => {
  const { main } = await load();
  const dir = root(t, report());
  put(dir, BASELINE, '{"counts":{"a":0}}');
  const bad = collect();
  assert.equal(main([], bad.io, dir), 2);
  assert.match(bad.err[0], /^knip: .*knip-baseline\.json is not a valid baseline$/);

  const { io, err } = collectThrowing('plain text');
  put(dir, BASELINE, '{"counts":{}}');
  assert.equal(main([], io, dir), 2);
  assert.deepEqual(err, ['knip: plain text']);
});

test('the command line of the repository exits 2 with a message for an argument it does not know', () => {
  const run = cli('check-knip.ts', ['--nope']);
  assert.equal(run.status, 2);
  assert.equal(run.stdout, '');
  assert.equal(run.stderr, 'knip: unknown argument: --nope\n');
});

test('the command line, in a root of its own: --init, then a check, then a new finding fails', (t) => {
  const dir = copyScripts(t, ['check-knip.ts', 'gates/ratchet.ts']);
  cannedTool(dir, 'node_modules/.bin/knip', { stdout: report({ file: 'a.ts', exports: names('x') }), status: 1 });
  const options = { from: dir, cwd: dir };

  const init = cli('check-knip.ts', ['--init'], options);
  assert.equal(init.status, 0, init.stderr);
  assert.equal(init.stdout, 'knip: wrote the baseline with 1 tolerated finding(s)\n');
  const ok = cli('check-knip.ts', [], options);
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(ok.stdout, 'knip ok (1 tolerated finding(s) in the baseline)\n');

  cannedTool(dir, 'node_modules/.bin/knip', { stdout: report({ file: 'a.ts', exports: names('x', 'y') }), status: 1 });
  const bad = cli('check-knip.ts', [], options);
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /^NEW {3}a\.ts::exports::y \(1\)\nknip FAILED: /);
});
