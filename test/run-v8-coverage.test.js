// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/run-v8-coverage.mjs: a command run with V8's coverage in a clean folder, without the report c8 makes at once.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const file = path.join(__dirname, '..', 'scripts', 'run-v8-coverage.mjs');
// eslint-disable-next-line no-unsanitized/method -- the path of this repository's own script
const load = () => import(pathToFileURL(file).href);

function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'run-v8-'));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

test('run empties the coverage folder, hands it to the command and answers the command\'s status', async (t) => {
  const { run, COVERAGE_DIR } = await load();
  const cwd = folder(t);
  const dir = path.join(cwd, COVERAGE_DIR);
  assert.equal(COVERAGE_DIR, path.join('coverage', 'node', 'tmp'));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'coverage-old.json'), '{}');

  const seen = path.join(cwd, 'seen.json');
  const probe = `require('fs').writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ dir: process.env.NODE_V8_COVERAGE, cwd: process.cwd(), old: require('fs').existsSync(${JSON.stringify(path.join(dir, 'coverage-old.json'))}) })); process.exit(3)`;
  assert.equal(run([process.execPath, '-e', probe], { cwd }), 3, 'the status of the command');
  const { dir: given, cwd: ran, old } = JSON.parse(fs.readFileSync(seen, 'utf8'));
  assert.equal(fs.realpathSync(given), fs.realpathSync(dir), 'V8 writes its reports where c8 report reads them');
  assert.equal(fs.realpathSync(ran), fs.realpathSync(cwd), 'the command runs in the folder it is given');
  assert.equal(old, false, 'what an earlier run left is gone');
  assert.equal(fs.existsSync(dir), true);
});

test('run answers 0 for a command that works, 1 for one a signal ended or that cannot start', async (t) => {
  const { run } = await load();
  const cwd = folder(t);
  assert.equal(run([process.execPath, '-e', ''], { cwd }), 0);
  assert.equal(run([process.execPath, '-e', 'process.kill(process.pid, "SIGKILL")'], { cwd }), 1);
  assert.equal(run([path.join(cwd, 'no-such-command')], { cwd }), 1);
});

test('run says so when it has no command, and runs nothing', async (t) => {
  const { run } = await load();
  const cwd = folder(t);
  const lines = [];
  assert.equal(run([], { cwd, log: (line) => lines.push(line) }), 2);
  assert.deepEqual(lines, ['run-v8-coverage: no command to run']);
  assert.equal(fs.existsSync(path.join(cwd, 'coverage')), false);
});

test('run as a program it runs the command it is given in the current folder', (t) => {
  const cwd = folder(t);
  const done = spawnSync(process.execPath, [file, process.execPath, '-e', 'process.exit(process.env.NODE_V8_COVERAGE ? 0 : 9)'], { cwd, encoding: 'utf8' });
  assert.equal(done.status, 0, done.stderr);
  assert.equal(spawnSync(process.execPath, [file], { cwd, encoding: 'utf8' }).status, 2);
});
