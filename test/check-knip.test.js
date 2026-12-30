// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/check-knip.ts: the Knip gate, which fails on any finding. Knip is a stub that prints a canned JSON report.
const test = require('node:test');
const assert = require('node:assert/strict');
const { cannedTool, cli, collect, collectThrowing, copyScripts, loadScript, put, tempDir } = require('../testing/gate-fixtures');

const load = () => loadScript('check-knip.ts');
const KINDS = ['files', 'dependencies', 'devDependencies', 'optionalPeerDependencies', 'unlisted', 'binaries', 'unresolved', 'exports', 'types', 'enumMembers', 'namespaceMembers', 'catalog', 'catalogReferences', 'subpaths'];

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
  const issues = [{ file: 'src/a.ts', exports: names('x'), duplicates: [names('a', 'b'), names('c', 'd', 'e')] }, { file: 'src/b.ts', duplicates: [] }, { file: 'src/c.ts' }, { file: 'src/d.ts', types: names('T'), unknownKind: names('ignored') }];
  assert.deepEqual(keysOf({ issues }), ['src/a.ts::exports::x', 'src/a.ts::duplicates::a|b', 'src/a.ts::duplicates::c|d|e', 'src/d.ts::types::T']);
  assert.deepEqual(keysOf({ issues: [] }), []);
});

test('main passes when Knip finds nothing', async (t) => {
  const { main } = await load();
  const run = collect();
  assert.equal(main([], run.io, root(t, report(), { status: 0 })), 0);
  assert.deepEqual(run.out, ['knip ok']);
  assert.deepEqual(run.err, []);
});

test('main fails on any finding, lists them all and says what to do with one', async (t) => {
  const { main } = await load();
  const dir = root(t, report({ file: 'b.ts', files: names('b.ts') }, { file: 'a.ts', exports: names('x'), unlisted: names('left-pad') }));
  // No file tolerates a finding: what the gate once kept beside it changes nothing.
  put(dir, '.knip-baseline.json', JSON.stringify({ version: 1, counts: { 'a.ts::exports::x': 1 } }));
  const run = collect();
  assert.equal(main([], run.io, dir), 1);
  assert.deepEqual(run.out, []);
  assert.deepEqual(run.err.slice(0, -1), ['a.ts::exports::x', 'a.ts::unlisted::left-pad', 'b.ts::files::b.ts']);
  assert.match(run.err.at(-1), /^knip FAILED: 3 finding\(s\)\. Delete what nothing uses, take `export` off .* `\/\*\* @public <who reaches it and how>\. \*\/`\.$/);
});

test('main takes no argument: there is no baseline to write or to update', async () => {
  const { main } = await load();
  for (const flag of ['--init', '--update-baseline', '--bogus']) {
    const run = collect();
    assert.equal(main([flag], run.io, '/nonexistent'), 2);
    assert.deepEqual(run.err, [`knip: unknown argument: ${flag}`]);
  }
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

test('main exits 2 when something throws a value that is not an Error', async (t) => {
  const { main } = await load();
  const { io, err } = collectThrowing('plain text');
  assert.equal(main([], io, root(t, report(), { status: 0 })), 2);
  assert.deepEqual(err, ['knip: plain text']);
});

test('the command line of the repository exits 2 with a message for an argument it does not know', () => {
  const run = cli('check-knip.ts', ['--nope']);
  assert.equal(run.status, 2);
  assert.equal(run.stdout, '');
  assert.equal(run.stderr, 'knip: unknown argument: --nope\n');
});

test('the command line, in a root of its own: a clean report passes, a finding fails', (t) => {
  const dir = copyScripts(t, ['check-knip.ts', 'gates/ratchet.ts']);
  cannedTool(dir, 'node_modules/.bin/knip', { stdout: report() });
  const options = { from: dir, cwd: dir };

  const ok = cli('check-knip.ts', [], options);
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(ok.stdout, 'knip ok\n');

  cannedTool(dir, 'node_modules/.bin/knip', { stdout: report({ file: 'a.ts', exports: names('y') }), status: 1 });
  const bad = cli('check-knip.ts', [], options);
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /^a\.ts::exports::y\nknip FAILED: 1 finding/);
});
