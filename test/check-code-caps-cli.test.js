// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/check-code-caps.ts: which files it measures, its baseline, and the command line.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { cli, collect, collectThrowing, git, initRepo, isolateGit, loadScript, put, read, tempDir } = require('../testing/gate-fixtures');

const load = () => loadScript('check-code-caps.ts');
const BASELINE = '.code-caps-baseline.json';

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

test('loadBaseline reads the violations, gives {} without a file, and refuses what is not a baseline', async (t) => {
  const { loadBaseline } = await load();
  const root = tempDir(t);
  assert.deepEqual(loadBaseline(path.join(root, BASELINE)), {});
  put(root, BASELINE, JSON.stringify({ version: 1, violations: { 'a.ts::file::-': 600, 'b.ts::function::f': 0 } }));
  assert.deepEqual(loadBaseline(path.join(root, BASELINE)), { 'a.ts::file::-': 600, 'b.ts::function::f': 0 });
  for (const [index, text] of ['null', '3', '[]', '{}', '{"violations":null}', '{"violations":[]}', '{"violations":{"a":1.5}}', '{"violations":{"a":"1"}}'].entries()) {
    const file = put(root, `bad-${String(index)}.json`, text);
    assert.throws(() => loadBaseline(file), /is not a valid code-caps baseline/, text);
  }
});

test('writeBaseline writes the caps and the violations by code point', async (t) => {
  const { writeBaseline, loadBaseline, CAPS } = await load();
  const root = tempDir(t);
  const file = path.join(root, BASELINE);
  writeBaseline(file, { 'b.ts::file::-': 501, 'B.ts::file::-': 502, 'a.ts::function::f': 51 });
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(data.version, 1);
  assert.deepEqual(data.caps, CAPS);
  assert.deepEqual(Object.keys(data.violations), ['B.ts::file::-', 'a.ts::function::f', 'b.ts::file::-']);
  assert.ok(fs.readFileSync(file, 'utf8').endsWith('}\n'));
  assert.deepEqual(loadBaseline(file), data.violations);
});

const item = (path, kind, name, value) => ({ path, line: 1, kind, name, value });

test('compare sorts the violations into new, grown and better, and the baseline keys that are gone', async () => {
  const { compare } = await load();
  const same = item('a.ts', 'file', '-', 600);
  const grown = item('b.ts', 'function', 'f', 70);
  const better = item('c.ts', 'class', 'K', 310);
  const added = item('d.ts', 'params', 'g', 5);
  const baseline = { 'a.ts::file::-': 600, 'b.ts::function::f': 60, 'c.ts::class::K': 400, 'z.ts::file::-': 700, 'e.ts::file::-': 800 };
  const verdict = compare([same, grown, better, added], baseline);
  assert.deepEqual(verdict.added, [added]);
  assert.deepEqual(verdict.grown, [[grown, 60]]);
  assert.deepEqual(verdict.improved, [['c.ts::class::K', 400, 310]]);
  assert.deepEqual(verdict.fixed, ['e.ts::file::-', 'z.ts::file::-']);
});

test('ratcheted lowers the baseline to the current values, drops what is gone and adds nothing', async () => {
  const { ratcheted } = await load();
  const current = [item('a.ts', 'file', '-', 520), item('new.ts', 'file', '-', 900), item('b.ts', 'function', 'f', 80)];
  const baseline = { 'a.ts::file::-': 600, 'b.ts::function::f': 60, 'gone.ts::file::-': 700 };
  assert.deepEqual(ratcheted(current, baseline), { 'a.ts::file::-': 520, 'b.ts::function::f': 60 });
});

/** A repository with one over-long function (60 lines), as a folder `main` can be given with --root. */
function project(t, baseline) {
  isolateGit(t);
  const root = tempDir(t);
  put(root, 'src/long.ts', fn('long', 60));
  put(root, 'src/fine.ts', 'export const fine = 1;\n');
  if (baseline !== undefined) put(root, BASELINE, JSON.stringify({ version: 1, violations: baseline }));
  return root;
}

test('main rejects an argument it does not know, and a --root without a folder', async () => {
  const { main } = await load();
  for (const [argv, message] of [
    [['--bogus'], 'code caps: unknown argument: --bogus'],
    [['--root', '.', 'extra'], 'code caps: unknown argument: extra'],
    [['--root'], 'code caps: --root needs a folder'],
  ]) {
    const run = collect();
    assert.equal(main(argv, run.io), 2, argv.join(' '));
    assert.deepEqual(run.err, [message]);
    assert.deepEqual(run.out, []);
  }
});

test('main checks the repository against the baseline: ok, and what is better or fixed is told', async (t) => {
  const { main } = await load();
  const root = project(t, { 'src/long.ts::function::long': 75, 'src/gone.ts::file::-': 900 });
  const run = collect();
  assert.equal(main(['--root', root], run.io), 0);
  assert.deepEqual(run.err, []);
  assert.deepEqual(run.out, [
    'better: src/long.ts::function::long 75 -> 60 (run --update-baseline to lock it in)',
    'fixed: src/gone.ts::file::- (run --update-baseline to drop it)',
    'code caps ok (1 tolerated violation(s) in the baseline)',
  ]);
});

test('main fails for a new or a grown violation and describes each kind of cap', async (t) => {
  const { main } = await load();
  const root = project(t, { 'src/long.ts::function::long': 55 });
  put(root, 'src/wide.ts', '// c\n'.repeat(501));
  put(root, 'src/many.ts', 'function many(a, b, c, d, e) {}\n');
  put(root, 'src/Big.ts', `class Big {\n${members(299)}\n}\n`);
  put(root, 'src/deep.ts', `function deep() {\n${'if (x) {\n'.repeat(5)}${'}\n'.repeat(5)}}\n`);
  const run = collect();
  assert.equal(main(['--root', root], run.io), 1);
  assert.deepEqual(run.out, []);
  assert.deepEqual(run.err, [
    "NEW   src/Big.ts:1: class 'Big' = 301 lines (cap 300)",
    "NEW   src/deep.ts:1: nesting 'deep' = 5 (cap 4)",
    "NEW   src/many.ts:1: params 'many' = 5 (cap 4)",
    'NEW   src/wide.ts:1: file = 501 lines (cap 500)',
    "GREW  src/long.ts:1: function 'long' = 60 lines (cap 50) (baseline 55)",
    'code caps FAILED: new or grown violations (see above)',
  ]);
});

test('main --init writes the baseline from today\'s violations, and needs --force to replace one', async (t) => {
  const { main } = await load();
  const root = project(t);
  const first = collect();
  assert.equal(main(['--root', root, '--init'], first.io), 0);
  assert.deepEqual(first.out, [`wrote ${BASELINE} with 1 tolerated violation(s)`]);
  assert.deepEqual(JSON.parse(read(root, BASELINE)).violations, { 'src/long.ts::function::long': 60 });

  put(root, 'src/more.ts', fn('more', 70));
  const refused = collect();
  assert.equal(main(['--root', root, '--init'], refused.io), 2);
  assert.deepEqual(refused.err, [`${BASELINE} exists: use --force to overwrite`]);
  assert.equal(Object.keys(JSON.parse(read(root, BASELINE)).violations).length, 1);

  const forced = collect();
  assert.equal(main(['--force', '--init', '--root', root], forced.io), 0);
  assert.equal(Object.keys(JSON.parse(read(root, BASELINE)).violations).length, 2);
});

test('main --update-baseline ratchets down, and refuses while a violation is new or grown', async (t) => {
  const { main } = await load();
  const root = project(t, { 'src/long.ts::function::long': 75, 'src/gone.ts::file::-': 900 });
  const ok = collect();
  assert.equal(main(['--root', root, '--update-baseline'], ok.io), 0);
  assert.deepEqual(ok.out, [`${BASELINE} updated`]);
  assert.deepEqual(JSON.parse(read(root, BASELINE)).violations, { 'src/long.ts::function::long': 60 });

  put(root, 'src/long.ts', fn('long', 61));
  const refused = collect();
  assert.equal(main(['--root', root, '--update-baseline'], refused.io), 1);
  assert.deepEqual(refused.err, [
    "GREW  src/long.ts:1: function 'long' = 61 lines (cap 50) (baseline 60)",
    'refusing to update: fix new/grown violations first',
  ]);
  assert.deepEqual(JSON.parse(read(root, BASELINE)).violations, { 'src/long.ts::function::long': 60 });
});

test('main exits 2 when the baseline is unreadable, or when something else throws', async (t) => {
  const { main } = await load();
  const root = project(t);
  put(root, BASELINE, '{"violations":[]}');
  const broken = collect();
  assert.equal(main(['--root', root], broken.io), 2);
  assert.deepEqual(broken.err, [`code caps: ${BASELINE} is not a valid code-caps baseline`]);

  put(root, BASELINE, '{');
  const syntax = collect();
  assert.equal(main(['--root', root], syntax.io), 2);
  assert.match(syntax.err[0], /^code caps: /);

  const { io, err } = collectThrowing('plain text');
  assert.equal(main(['--root', root, '--init', '--force'], io), 2);
  assert.deepEqual(err, ['code caps: plain text']);
});

test('the command line: exit 0 and a line on stdout, exit 1 and the findings on stderr', async (t) => {
  const root = project(t, { 'src/long.ts::function::long': 60 });
  const ok = cli('check-code-caps.ts', ['--root', root]);
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(ok.stdout, 'code caps ok (1 tolerated violation(s) in the baseline)\n');
  assert.equal(ok.stderr, '');

  put(root, 'src/long.ts', fn('long', 61));
  const bad = cli('check-code-caps.ts', ['--root', root]);
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /GREW {2}src\/long\.ts:1: function 'long' = 61 lines/);
  assert.match(bad.stderr, /code caps FAILED/);

  const unknown = cli('check-code-caps.ts', ['--nope']);
  assert.equal(unknown.status, 2);
  assert.equal(unknown.stderr, 'code caps: unknown argument: --nope\n');
});
