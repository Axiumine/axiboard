// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The quit of the app while a check is at work. Stopping is for good, so it has a file of its own.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const { runCommand } = require(srcPaths.file('schedules/command'));
const { createSchedules } = require(srcPaths.file('app/schedule-wiring'));

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
async function until(done) {
  for (const end = performance.now() + 60_000; !done() && performance.now() < end;) await new Promise((resolve) => setTimeout(resolve, 20));
  return done();
}

test('at the quit a command still running is ended with what it started, and none starts after', { skip: process.platform === 'win32' }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-stop-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const env = { ...process.env, HOME: dir, SHELL: '/bin/sh' };
  const database = new DatabaseSync(':memory:');
  database.exec('CREATE TABLE schedules (id TEXT PRIMARY KEY, lastRunAt TEXT, lastSessionId TEXT)');
  const schedules = createSchedules({ db: { database }, addSink() {} });
  let answered = false;
  const note = () => {
    answered = true;
  };
  const file = path.join(dir, 'pid');
  void runCommand(`sleep 47 & echo $! > '${file}'; wait`, dir, env).then(note);
  assert.equal(await until(() => fs.existsSync(file) && fs.readFileSync(file, 'utf8').endsWith('\n')), true);
  const pid = Number(fs.readFileSync(file, 'utf8'));

  schedules.stop();
  assert.equal(await until(() => !alive(pid)), true);

  void runCommand('echo x > after', dir, env).then(note);
  // Longer than a pipe is waited for: neither has anybody left to answer.
  await new Promise((resolve) => setTimeout(resolve, 1500));
  assert.equal(answered, false);
  assert.equal(fs.existsSync(path.join(dir, 'after')), false);
});
