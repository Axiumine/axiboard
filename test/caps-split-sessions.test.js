// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Sessions: a CBM process that does not stop is killed, a session folder with no transcript names no project, a control
// socket closed before it listened, and the plan-accept of a transcript with a slug and of one without.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { stopProcess } = require(srcPaths.file('cbm-client-session'));
const claude = require(srcPaths.file('harnesses/claude'));
const { createControlSocket } = require(srcPaths.file('ide-bridge-control'));
const { isPlanAccept } = require(srcPaths.file('session-transitions-signals'));

function tmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'caps-split-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A CBM process that ignores what it is told; `onKill` hears every signal. */
const stubborn = (onKill) => ({ stdin: { end() {} }, on() {}, kill: onKill });

test('a CBM process still there after the grace time is killed, and one that is gone by then is let be', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const signals = [];
  const stays = stubborn((signal) => signals.push(signal));
  const gone = stubborn((signal) => {
    signals.push(`gone ${signal}`);
    throw new Error('no such process');
  });
  stopProcess({ child: stays }, stays);
  stopProcess({ child: null }, gone);
  assert.deepEqual(signals, ['SIGTERM', 'gone SIGTERM']);
  t.mock.timers.tick(2000);
  assert.deepEqual(signals, ['SIGTERM', 'gone SIGTERM', 'SIGKILL', 'gone SIGKILL']);
});

test('a session folder with neither a transcript nor subagents names no project', (t) => {
  const dir = tmp(t);
  fs.mkdirSync(path.join(dir, 'session', 'tool-results'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'session', 'notes.txt'), JSON.stringify({ cwd: '/work/not-a-transcript' }));
  assert.equal(claude.deriveProjectPath(dir), null);
});

test('a control socket that never listened closes at once and removes nothing', async (t) => {
  const address = path.join(tmp(t), 'control.sock');
  fs.writeFileSync(address, 'of another bridge');
  const control = createControlSocket({ address, platform: 'linux', secret: 's', helloTimeoutMs: 10 }, {});
  await control.close();
  assert.equal(fs.existsSync(address), true);
});

test('a plan-accept needs the slug of the new transcript at the end of the old one', (t) => {
  const dir = tmp(t);
  const newFile = path.join(dir, 'new.jsonl');
  const planned = path.join(dir, 'planned.jsonl');
  const unnamed = path.join(dir, 'unnamed.jsonl');
  fs.writeFileSync(newFile, '{}\n');
  fs.writeFileSync(planned, `${JSON.stringify({ slug: 'blue-fox', tool: 'ExitPlanMode' })}\n`);
  fs.writeFileSync(unnamed, `${JSON.stringify({ tool: 'ExitPlanMode' })}\n`);
  const when = new Date('2026-01-01T00:00:00.000Z');
  for (const file of [newFile, planned, unnamed]) fs.utimesSync(file, when, when);
  const signals = { planContent: true, slug: 'blue-fox' };
  assert.equal(isPlanAccept(signals, planned, newFile), true);
  assert.equal(isPlanAccept(signals, unnamed, newFile), false);
});
