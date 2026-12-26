// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/check-code-caps.ts: which files it measures, and the command line.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { cli, collect, collectThrowing, git, initRepo, isolateGit, loadScript, put, tempDir } = require('../testing/gate-fixtures');

const load = () => loadScript('check-code-caps.ts');

/** `count` one-line class members. */
const members = (count) => Array.from({ length: count }, (_, index) => ['  p', String(index), ' = 0;'].join('')).join('\n');

/** A function of exactly `lines` lines. */
const fn = (name, lines) => `function ${name}() {\n${Array.from({ length: lines - 2 }, () => '  void 0;').join('\n')}\n}\n`;

/** The keys of the violations `measureRepo` finds under `root`. */
async function found(root) {
  const { measureRepo } = await load();
  return measureRepo(root).map((item) => `${item.path}::${item.kind}::${item.name}`);
}

test('measureRepo reads the source files outside the excluded folders, generated code and frozen code, in code point order', async (t) => {
  isolateGit(t);
  const root = tempDir(t);
  const long = fn('long', 60);
  const wide = '// c\n'.repeat(501);
  for (const name of ['src/b.ts', 'src/a.tsx', 'src/c.mjs', 'src/d.cjs', 'src/e.jsx', 'src/f.mts', 'Z.js', 'a.js']) put(root, name, long);
  const skipped = [
    'README.md',
    'src/data.json',
    'node_modules/dep/index.js',
    'src/node_modules/dep.js',
    'out/main.js',
    'coverage/report.js',
    'build/x.js',
    'dist/x.js',
    '.claude/x.js',
    '.stryker-tmp/x.js',
    'reports/x.js',
    'test-results/x.js',
    'playwright-report/x.js',
    'src/x.generated.ts',
    'testing/classic/c.js',
    'test/fixtures/f.js',
    'templates/t.js',
    'src/renderer/legacy/l.js',
  ];
  for (const name of skipped) put(root, name, wide);
  fs.mkdirSync(path.join(root, 'folder.js'));
  put(root, 'folder.js/readme.txt', 'not source');
  assert.deepEqual(await found(root), [
    'Z.js::function::long',
    'a.js::function::long',
    'src/a.tsx::function::long',
    'src/b.ts::function::long',
    'src/c.mjs::function::long',
    'src/d.cjs::function::long',
    'src/e.jsx::function::long',
    'src/f.mts::function::long',
  ]);
});

test('measureRepo in a git repository reads what git knows: tracked and untracked files, not ignored ones', async (t) => {
  isolateGit(t);
  const root = tempDir(t);
  initRepo(root);
  put(root, '.gitignore', 'ignored.ts\n');
  put(root, 'tracked.ts', fn('tracked', 60));
  put(root, 'removed.ts', fn('removed', 60));
  git(root, 'add', '.');
  git(root, 'commit', '-q', '-m', 'first');
  fs.rmSync(path.join(root, 'removed.ts'));
  put(root, 'untracked.ts', fn('untracked', 60));
  put(root, 'ignored.ts', fn('ignored', 60));
  put(root, 'node_modules/dep.js', fn('dep', 60));
  assert.deepEqual(await found(root), ['tracked.ts::function::tracked', 'untracked.ts::function::untracked']);
});

test('measureRepo measures a file once when git lists it once per stage of a merge conflict', async (t) => {
  isolateGit(t);
  const root = tempDir(t);
  initRepo(root);
  const base = `${fn('long', 60)}export const v = 0;\n`;
  put(root, 'a.ts', base);
  git(root, 'add', '.');
  git(root, 'commit', '-q', '-m', 'base');
  git(root, 'switch', '-q', '-c', 'side');
  put(root, 'a.ts', base.replace('v = 0', 'v = 1'));
  git(root, 'commit', '-q', '-am', 'side');
  git(root, 'switch', '-q', '-');
  put(root, 'a.ts', base.replace('v = 0', 'v = 2'));
  git(root, 'commit', '-q', '-am', 'main');
  assert.throws(() => git(root, 'merge', 'side'), /git merge side/);
  assert.equal(git(root, 'ls-files', '--unmerged').trim().split('\n').length, 3);
  assert.deepEqual(await found(root), ['a.ts::function::long']);
});

test('measureRepo falls back to walking the folder when it is not a git repository', async (t) => {
  isolateGit(t);
  const root = tempDir(t);
  put(root, '.gitignore', 'seen.ts\n');
  put(root, 'seen.ts', fn('seen', 60));
  assert.deepEqual(await found(root), ['seen.ts::function::seen']);
});

/** A repository with one over-long function (60 lines), as a folder `main` can be given with --root. */
function project(t) {
  isolateGit(t);
  const root = tempDir(t);
  put(root, 'src/long.ts', fn('long', 60));
  put(root, 'src/fine.ts', 'export const fine = 1;\n');
  return root;
}

const failed = (count) => `code caps FAILED: ${String(count)} over a cap (see above). There is no list of exceptions: make it fit.`;

test('main rejects an argument it does not know, and a --root without a folder', async () => {
  const { main } = await load();
  for (const [argv, message] of [
    [['--update-baseline'], 'code caps: unknown argument: --update-baseline'],
    [['--root', '.', 'extra'], 'code caps: unknown argument: extra'],
    [['--root'], 'code caps: --root needs a folder'],
  ]) {
    const run = collect();
    assert.equal(main(argv, run.io), 2, argv.join(' '));
    assert.deepEqual(run.err, [message]);
    assert.deepEqual(run.out, []);
  }
});

test('main fails for everything that is over a cap, and no list of exceptions lets it through', async (t) => {
  const { main } = await load();
  const root = project(t);
  put(root, '.code-caps-baseline.json', JSON.stringify({ version: 1, violations: { 'src/long.ts::function::long': 60 } }));
  put(root, 'src/wide.ts', '// c\n'.repeat(501));
  put(root, 'src/many.ts', 'function many(a, b, c, d, e) {}\n');
  put(root, 'src/Big.ts', `class Big {\n${members(299)}\n}\n`);
  put(root, 'src/deep.ts', `function deep() {\n${'if (x) {\n'.repeat(5)}${'}\n'.repeat(5)}}\n`);
  const run = collect();
  assert.equal(main(['--root', root], run.io), 1);
  assert.deepEqual(run.out, []);
  assert.deepEqual(run.err, [
    "src/Big.ts:1: class 'Big' = 301 lines (cap 300)",
    "src/deep.ts:1: nesting 'deep' = 5 (cap 4)",
    "src/long.ts:1: function 'long' = 60 lines (cap 50)",
    "src/many.ts:1: params 'many' = 5 (cap 4)",
    'src/wide.ts:1: file = 501 lines (cap 500)',
    failed(5),
  ]);
});

test('main --files measures those files alone, and leaves out what the caps do not hold', async (t) => {
  const { main } = await load();
  const root = project(t);
  put(root, 'out/built.js', fn('built', 60));
  put(root, 'notes.md', 'x\n'.repeat(900));
  const ok = collect();
  assert.equal(main(['--root', root, '--files', 'src/fine.ts', 'out/built.js', 'notes.md', 'src/gone.ts'], ok.io), 0);
  assert.deepEqual(ok.out, ['code caps ok']);
  const none = collect();
  assert.equal(main(['--root', root, '--files'], none.io), 0);
  assert.deepEqual(none.out, ['code caps ok']);
  const bad = collect();
  assert.equal(main(['--root', root, '--files', 'src/long.ts', 'src/long.ts'], bad.io), 1);
  assert.deepEqual(bad.err, ["src/long.ts:1: function 'long' = 60 lines (cap 50)", failed(1)]);
});

test('main exits 2 when a folder cannot be read, or when something else throws', async (t) => {
  const { main } = await load();
  const root = project(t);
  const gone = collect();
  assert.equal(main(['--root', path.join(root, 'gone')], gone.io), 2);
  assert.match(gone.err[0], /^code caps: /);

  const { io, err } = collectThrowing('plain text');
  assert.equal(main(['--root', root, '--files', 'src/fine.ts'], io), 2);
  assert.deepEqual(err, ['code caps: plain text']);
});

test('the command line: exit 0 and a line on stdout, exit 1 and the findings on stderr', async (t) => {
  const root = project(t);
  const ok = cli('check-code-caps.ts', ['--root', root, '--files', 'src/fine.ts']);
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(ok.stdout, 'code caps ok\n');
  assert.equal(ok.stderr, '');

  const bad = cli('check-code-caps.ts', ['--root', root]);
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /src\/long\.ts:1: function 'long' = 60 lines/);
  assert.match(bad.stderr, /code caps FAILED/);

  const unknown = cli('check-code-caps.ts', ['--nope']);
  assert.equal(unknown.status, 2);
  assert.equal(unknown.stderr, 'code caps: unknown argument: --nope\n');
});
