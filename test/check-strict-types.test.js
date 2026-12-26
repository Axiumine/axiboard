// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/check-strict-types.ts: the strict-types ratchet. tsc is a stub that prints canned output per project.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { REPO, argsOf, cli, collect, collectThrowing, copyScripts, loadScript, put, read, tempDir, tscStub } = require('../testing/gate-fixtures');

const load = () => loadScript('check-strict-types.ts');
const BASELINE = '.strict-types-baseline.json';

/** A root whose tsc prints `byProject[project]` for the projects it names and nothing, with status 0, for the others. */
async function root(t, byProject = {}) {
  const { PROJECTS } = await load();
  const dir = tempDir(t);
  tscStub(dir, Object.fromEntries(PROJECTS.map((project) => [project, byProject[project] ?? {}])));
  return dir;
}

const error = (file, code, line = 3, column = 5) => `${file}(${line},${column}): error ${code}: Something is wrong.\n`;

test('every project is a tsconfig of the repository', async () => {
  const { PROJECTS } = await load();
  assert.ok(PROJECTS.length > 0);
  for (const project of PROJECTS) assert.ok(fs.existsSync(path.join(REPO, project)), project);
});

test('errorKeys keeps the file and the code of each error line, with / for \\, and nothing else', async () => {
  const { errorKeys } = await load();
  const output = [
    "src/a.ts(3,5): error TS2322: Type 'x' is not assignable to type 'y'.",
    "  Type 'x' is missing the following properties.",
    'shared\\src\\b.ts(10,1): error TS7053: Element implicitly has an any type.',
    'src/(group)/c.ts(1,1): error TS1005: ; expected.',
    "src/d.ts(1,1): warning TS6133: 'x' is declared but never used.",
    "error TS5083: Cannot read file 'tsconfig.json'.",
    '',
    'src/e.ts(2,2): error TS2322: Again.',
  ].join('\r\n');
  assert.deepEqual(errorKeys(output), ['src/a.ts::TS2322', 'shared/src/b.ts::TS7053', 'src/(group)/c.ts::TS1005', 'src/e.ts::TS2322']);
  assert.deepEqual(errorKeys(''), []);
  assert.deepEqual(errorKeys('Found 0 errors.\n'), []);
});

test('main compiles every project again with the two strict options, in the root', async (t) => {
  const { main, PROJECTS } = await load();
  const dir = await root(t);
  const run = collect();
  assert.equal(await main(['--init'], run.io, dir), 0);
  const tsc = path.join(dir, 'node_modules/typescript/bin/tsc');
  for (const project of PROJECTS) {
    assert.deepEqual(argsOf(tsc, project), [
      fs.realpathSync(dir),
      '-p',
      project,
      '--noEmit',
      '--pretty',
      'false',
      '--noUncheckedIndexedAccess',
      '--exactOptionalPropertyTypes',
    ]);
  }
});

test('main --init writes the errors per file and code, adding up what every project reports', async (t) => {
  const { main } = await load();
  const dir = await root(t, {
    'tsconfig.json': { stdout: error('src/a.ts', 'TS2532') + error('src/a.ts', 'TS2532', 4) + error('src/b.ts', 'TS2375'), status: 2 },
    'tsconfig.common.json': { stderr: error('src/a.ts', 'TS2532', 5), status: 2 },
    'shared/tsconfig.json': { stdout: error('shared/src/c.ts', 'TS2379'), status: 2 },
  });
  const run = collect();
  assert.equal(await main(['--init'], run.io, dir), 0);
  assert.deepEqual(run.out, ['strict types: wrote the baseline with 5 tolerated finding(s)']);
  assert.deepEqual(JSON.parse(read(dir, BASELINE)).counts, {
    'shared/src/c.ts::TS2379': 1,
    'src/a.ts::TS2532': 3,
    'src/b.ts::TS2375': 1,
  });
  const again = collect();
  assert.equal(await main(['--init'], again.io, dir), 2);
  assert.match(again.err[0], /^strict types: .*\.strict-types-baseline\.json exists: use --force to overwrite$/);
  assert.equal(await main(['--force', '--init'], collect().io, dir), 0);
});

test('main counts an error once, by file, line, column and code, however many projects report it', async (t) => {
  const { main } = await load();
  const shared = error('src/a.ts', 'TS2532') + error('src/a.ts', 'TS2532', 3, 9) + error('src/a.ts', 'TS2375');
  const dir = await root(t, {
    'tsconfig.json': { stdout: shared, status: 2 },
    // The same three through another project, one of them with \\ for /, and one of their own line.
    'tsconfig.scripts.json': { stdout: shared.replaceAll('src/a.ts', 'src\\a.ts') + error('src/a.ts', 'TS2532', 7), status: 2 },
    'e2e/tsconfig.json': { stderr: error('src/a.ts', 'TS2532'), status: 2 },
  });
  assert.equal(await main(['--init'], collect().io, dir), 0);
  assert.deepEqual(JSON.parse(read(dir, BASELINE)).counts, { 'src/a.ts::TS2375': 1, 'src/a.ts::TS2532': 3 });
});

test('main checks the errors against the baseline: ok when nothing is new', async (t) => {
  const { main } = await load();
  const dir = await root(t, { 'tsconfig.json': { stdout: error('src/a.ts', 'TS2532'), status: 2 } });
  put(dir, BASELINE, JSON.stringify({ version: 1, counts: { 'src/a.ts::TS2532': 2 } }));
  const run = collect();
  assert.equal(await main([], run.io, dir), 0);
  assert.deepEqual(run.out, [
    'better: src/a.ts::TS2532 2 -> 1 (run --update-baseline to lock it in)',
    'strict types ok (1 tolerated finding(s) in the baseline)',
  ]);
});

test('main fails on an error that is new or more frequent, and says how to see it', async (t) => {
  const { main } = await load();
  const dir = await root(t, {
    'tsconfig.json': { stdout: error('src/a.ts', 'TS2532') + error('src/a.ts', 'TS2532', 4) + error('src/new.ts', 'TS2375'), status: 2 },
  });
  put(dir, BASELINE, JSON.stringify({ version: 1, counts: { 'src/a.ts::TS2532': 1 } }));
  const run = collect();
  assert.equal(await main([], run.io, dir), 1);
  assert.deepEqual(run.err, [
    'NEW   src/new.ts::TS2375 (1)',
    'GREW  src/a.ts::TS2532 1 -> 2',
    'strict types FAILED: new or grown findings (see above). Run tsc -p <tsconfig> --noUncheckedIndexedAccess --exactOptionalPropertyTypes to see them.',
  ]);
});

test('main --update-baseline lowers the baseline to the errors that are left', async (t) => {
  const { main } = await load();
  const dir = await root(t, { 'tsconfig.json': { stdout: error('src/a.ts', 'TS2532'), status: 2 } });
  put(dir, BASELINE, JSON.stringify({ version: 1, counts: { 'src/a.ts::TS2532': 4, 'src/gone.ts::TS2532': 1 } }));
  const run = collect();
  assert.equal(await main(['--update-baseline'], run.io, dir), 0);
  assert.deepEqual(JSON.parse(read(dir, BASELINE)).counts, { 'src/a.ts::TS2532': 1 });
});

test('main exits 2 for an argument it does not know', async () => {
  const { main } = await load();
  const run = collect();
  assert.equal(await main(['--nope'], run.io, '/nonexistent'), 2);
  assert.deepEqual(run.err, ['strict types: unknown argument: --nope']);
});

test('main exits 2 when tsc stops without reporting an error, and says which project', async (t) => {
  const { main } = await load();
  const dir = await root(t, { 'tsconfig.preload.json': { stderr: "error TS5083: Cannot read file 'tsconfig.preload.json'.\n", status: 1 } });
  const run = collect();
  assert.equal(await main([], run.io, dir), 2);
  assert.deepEqual(run.err, ["strict types: tsc -p tsconfig.preload.json failed: error TS5083: Cannot read file 'tsconfig.preload.json'."]);
});

test('main exits 2 when tsc is not there, and when the baseline is not one', async (t) => {
  const { main } = await load();
  const empty = tempDir(t);
  const missing = collect();
  assert.equal(await main([], missing.io, empty), 2);
  assert.match(missing.err[0], /^strict types: tsc -p tsconfig\.json failed: .*Cannot find module/s);

  const dir = await root(t);
  put(dir, BASELINE, '[]');
  const bad = collect();
  assert.equal(await main([], bad.io, dir), 2);
  assert.match(bad.err[0], /^strict types: .*is not a valid baseline$/);
});

test('main exits 2 when something throws a value that is not an Error', async (t) => {
  const { main } = await load();
  const dir = await root(t);
  const { io, err } = collectThrowing('plain text');
  assert.equal(await main([], io, dir), 2);
  assert.deepEqual(err, ['strict types: plain text']);
});

test('the command line of the repository exits 2 with a message for an argument it does not know', () => {
  const run = cli('check-strict-types.ts', ['--nope']);
  assert.equal(run.status, 2);
  assert.equal(run.stderr, 'strict types: unknown argument: --nope\n');
});

test('the command line, in a root of its own: --init, then a check, then a new error fails', async (t) => {
  const { PROJECTS } = await load();
  const dir = copyScripts(t, ['check-strict-types.ts', 'gates/ratchet.ts']);
  const clean = Object.fromEntries(PROJECTS.map((project) => [project, {}]));
  tscStub(dir, clean);
  const options = { from: dir, cwd: dir };

  const init = cli('check-strict-types.ts', ['--init'], options);
  assert.equal(init.status, 0, init.stderr);
  assert.equal(init.stdout, 'strict types: wrote the baseline with 0 tolerated finding(s)\n');
  const ok = cli('check-strict-types.ts', [], options);
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(ok.stdout, 'strict types ok (0 tolerated finding(s) in the baseline)\n');

  tscStub(dir, { ...clean, 'tsconfig.json': { stdout: error('src/a.ts', 'TS2532'), status: 2 } });
  const bad = cli('check-strict-types.ts', [], options);
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /^NEW {3}src\/a\.ts::TS2532 \(1\)\n/);
});
