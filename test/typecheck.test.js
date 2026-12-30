// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/typecheck.ts: tsc over every project, each error told once. tsc is a stub that prints canned output per project.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { REPO, argsOf, cli, collect, copyScripts, loadScript, tempDir, tscStub } = require('../testing/gate-fixtures');

const load = () => loadScript('typecheck.ts');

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

test('messagesIn gives each message with the indented lines that explain it, and none for no output', async () => {
  const { messagesIn } = await load();
  const output = ["src/a.ts(3,5): error TS2322: Type 'x' is not assignable to type 'y'.", "  Type 'x' is missing.", '    More of it.', "error TS5083: Cannot read file 'tsconfig.json'.", ''].join('\r\n');
  assert.deepEqual(messagesIn(output), ["src/a.ts(3,5): error TS2322: Type 'x' is not assignable to type 'y'.\r\n  Type 'x' is missing.\r\n    More of it.", "error TS5083: Cannot read file 'tsconfig.json'."]);
  assert.deepEqual(messagesIn(''), []);
  assert.deepEqual(messagesIn('\n'), []);
});

test('main compiles every project in the root, adding no option, and passes when none has an error', async (t) => {
  const { main, PROJECTS } = await load();
  const dir = await root(t);
  const run = collect();
  assert.equal(await main([], run.io, dir), 0);
  assert.deepEqual(run.out, [`typecheck ok (${PROJECTS.length} projects)`]);
  assert.deepEqual(run.err, []);
  const tsc = path.join(dir, 'node_modules/typescript/bin/tsc');
  for (const project of PROJECTS) assert.deepEqual(argsOf(tsc, project), [fs.realpathSync(dir), '-p', project, '--noEmit', '--pretty', 'false']);
});

test('main tells each error once, however many projects report it, and names the projects that failed', async (t) => {
  const { main } = await load();
  const explained = `${error('shared/src/c.ts', 'TS2379').trim()}\n  Because of this.\n`;
  const dir = await root(t, {
    'tsconfig.json': { stdout: error('src/a.ts', 'TS2532') + error('src/b.ts', 'TS2375'), status: 2 },
    'tsconfig.common.json': { stderr: error('src/a.ts', 'TS2532'), status: 2 },
    'shared/tsconfig.json': { stdout: explained, status: 2 },
  });
  const run = collect();
  assert.equal(await main([], run.io, dir), 1);
  assert.deepEqual(run.out, []);
  assert.deepEqual(run.err, [error('src/a.ts', 'TS2532').trim(), error('src/b.ts', 'TS2375').trim(), explained.trim(), 'typecheck FAILED: 3 error(s) in tsconfig.json, tsconfig.common.json, shared/tsconfig.json']);
});

test('main fails for a tsc that fails and says nothing', async (t) => {
  const { main } = await load();
  const dir = await root(t, { 'tsconfig.preload.json': { status: 1 } });
  const run = collect();
  assert.equal(await main([], run.io, dir), 1);
  assert.deepEqual(run.err, ['typecheck FAILED: 0 error(s) in tsconfig.preload.json']);
});

test('main fails when tsc is not there, and prints what Node said', async (t) => {
  const { main } = await load();
  const run = collect();
  assert.equal(await main([], run.io, tempDir(t)), 1);
  assert.match(run.err.join('\n'), /Cannot find module/);
  assert.match(run.err.at(-1), /^typecheck FAILED: \d+ error\(s\) in tsconfig\.json, /);
});

test('main exits 2 for an argument', async () => {
  const { main } = await load();
  const run = collect();
  assert.equal(await main(['--nope'], run.io, '/nonexistent'), 2);
  assert.deepEqual(run.err, ['typecheck: unknown argument: --nope']);
});

test('the command line of the repository exits 2 with a message for an argument', () => {
  const run = cli('typecheck.ts', ['--nope']);
  assert.equal(run.status, 2);
  assert.equal(run.stderr, 'typecheck: unknown argument: --nope\n');
});

test('the command line, in a root of its own: a clean check passes, an error fails', async (t) => {
  const { PROJECTS } = await load();
  const dir = copyScripts(t, ['typecheck.ts', 'gates/io.ts']);
  const clean = Object.fromEntries(PROJECTS.map((project) => [project, {}]));
  tscStub(dir, clean);
  const options = { from: dir, cwd: dir };

  const ok = cli('typecheck.ts', [], options);
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(ok.stdout, `typecheck ok (${PROJECTS.length} projects)\n`);

  tscStub(dir, { ...clean, 'tsconfig.json': { stdout: error('src/a.ts', 'TS2532'), status: 2 } });
  const bad = cli('typecheck.ts', [], options);
  assert.equal(bad.status, 1);
  assert.ok(bad.stderr.endsWith(`${error('src/a.ts', 'TS2532')}typecheck FAILED: 1 error(s) in tsconfig.json\n`), bad.stderr);
});
