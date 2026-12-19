// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// .claude/skills/run-desktop/drive.sh: `start` puts the data folder in the tmux command itself (a new tmux session starts
// from the tmux server's environment, which an earlier driver may have filled), and `send` refuses a line the driver's
// terminal would wedge on. tmux is a script of this test that records what it is asked.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const DRIVE = path.join(__dirname, '..', '.claude', 'skills', 'run-desktop', 'drive.sh');

/** A folder with a tmux that has no session, records the command of new-session and answers like a driver that is ready. */
function rig(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ax-drive-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  fs.mkdirSync(path.join(dir, 'deps', 'node_modules', 'playwright-core'), { recursive: true });
  fs.writeFileSync(path.join(bin, 'tmux'), [
    '#!/bin/sh',
    'case "$1" in',
    '  has-session) exit 1 ;;',
    `  new-session) for last; do :; done; printf '%s\\n' "$last" > "${dir}/new-session"; printf '%s\\n' '---' >> "$AX_DRIVER_OUT/driver.out" ;;`,
    'esac',
    '',
  ].join('\n'), { mode: 0o755 });
  const run = (args, env = {}) => spawnSync('/bin/bash', [DRIVE, ...args], {
    encoding: 'utf8',
    env: { PATH: `${bin}:/usr/bin:/bin`, HOME: dir, TMPDIR: dir, AX_DRIVER_DEPS: path.join(dir, 'deps'), AX_DRIVER_OUT: path.join(dir, 'out'), ...env },
  });
  return { dir, run, started: () => fs.readFileSync(path.join(dir, 'new-session'), 'utf8').trim() };
}

test('start passes the data folder of the caller in the tmux command, like the other variables', (t) => {
  const r = rig(t);
  const answer = r.run(['start'], { AXIBOARD_DATA_DIR: path.join(r.dir, 'data with space') });
  assert.equal(answer.status, 0, answer.stderr);
  const cmd = r.started();
  assert.ok(cmd.startsWith(`AXIBOARD_DATA_DIR=${path.join(r.dir, 'data\\ with\\ space')} AX_DRIVER_OUT=`), cmd);
  assert.ok(cmd.includes('AX_DRIVER_DEPS='));
});

test('start without a data folder clears the one the tmux server may hold, so the driver uses its default', (t) => {
  const r = rig(t);
  const answer = r.run(['start']);
  assert.equal(answer.status, 0, answer.stderr);
  assert.ok(r.started().startsWith('unset AXIBOARD_DATA_DIR; AX_DRIVER_OUT='), r.started());
});

test('send refuses a line of 1000 characters or more, and says so, before it reaches the terminal', (t) => {
  const r = rig(t);
  const long = r.run(['send', `eval ${'x'.repeat(995)}`]);
  assert.equal(long.status, 1);
  assert.match(long.stdout, /the command is 1000 characters: a line must stay under 1000/);
  const edge = r.run(['send', `eval ${'x'.repeat(993)}`]);
  assert.match(edge.stdout, /not running: drive\.sh start first/, 'a line of 999 characters goes on to the session check');
  assert.equal(r.run(['send']).status, 1);
});
