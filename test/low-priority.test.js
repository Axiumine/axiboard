// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// low-priority.ts: what the agents run gives way to the rest of the computer.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const os = require('node:os');

const { createLowPriority, runAtLowPriority, sessionBegan } = require(srcPaths.file('low-priority'));
const { createSpawnSessionPty } = require(srcPaths.file('app/open-terminal'));

const LOW = os.constants.priority.PRIORITY_BELOW_NORMAL;
/** What a program lowered here ends at: these tests may run lower already, and nothing goes back up. */
const LOWERED = Math.max(LOW, os.getPriority());
const onUnix = { skip: process.platform === 'win32' && 'Windows has priority classes, not nice values' };

/** The rules with a system that only writes down what it is asked. */
function world(fail) {
  const asked = [];
  const warned = [];
  const low = createLowPriority({
    setPriority: (pid, priority) => {
      asked.push([pid, priority]);
      if (fail) throw fail;
    },
    log: { warn: (message) => warned.push(message) },
  });
  return { low, asked, warned };
}

test("the program of an agent's session is lowered, whether it was started now or picked up", () => {
  const { low, asked } = world();
  low.sessionBegan(41, { kind: 'cli', app: 'axiboard' });
  low.sessionBegan(42, {});
  assert.deepEqual(
    asked,
    [
      [41, LOW],
      [42, LOW],
    ],
    "a label of an older build names no kind: it is an agent's",
  );
});

test('a CLI the user added is lowered too, though its session is a terminal', () => {
  const { low, asked } = world();
  low.sessionBegan(41, { kind: 'terminal', otherCli: 'mine', otherCliName: 'Mine' });
  assert.deepEqual(asked, [[41, LOW]]);
});

test('a terminal of the user keeps the priority of any other program', () => {
  const { low, asked } = world();
  low.sessionBegan(41, { kind: 'terminal' });
  assert.deepEqual(asked, []);
});

/** The error os.setPriority throws, as Node makes it: the system's code is in `info`. */
const refusal = (code) => Object.assign(new Error(`uv_os_setpriority returned ${code}`), { code: 'ERR_SYSTEM_ERROR', info: { code } });

test('a session that runs inside Axiboard is told as it starts, and one in herdr-core by its engine alone', () => {
  const told = [];
  const deps = { hcEngine: null, pty: { spawn: () => ({ pid: 7 }) }, began: (pid, labels) => told.push([pid, labels]) };
  const { spawnSessionPty } = createSpawnSessionPty(() => deps);
  assert.equal(spawnSessionPty('claude', [], {}, { kind: 'cli' }).pid, 7);
  deps.hcEngine = { spawn: () => ({ pid: null }) };
  spawnSessionPty('claude', [], {}, { kind: 'cli' });
  assert.deepEqual(told, [[7, { kind: 'cli' }]]);
});

test('a program that ended meanwhile is nothing to say; one the system refuses is a warning, and never an error', () => {
  const gone = world(refusal('ESRCH'));
  gone.low.lower(41);
  assert.deepEqual([gone.asked.length, gone.warned], [1, []]);
  const refused = world(refusal('EPERM'));
  refused.low.lower(41);
  assert.deepEqual(refused.warned, ['[priority] could not lower process 41: uv_os_setpriority returned EPERM']);
});

test('a program that is lower already stays there, with nothing to say', () => {
  const { low, warned } = world(refusal('EACCES'));
  low.lower(41);
  assert.deepEqual(warned, []);
});

test('the system says that a program ended as the rule expects', onUnix, async () => {
  const child = spawn('/bin/sh', ['-c', 'exit 0'], { stdio: 'ignore' });
  await once(child, 'exit');
  assert.throws(
    () => os.setPriority(child.pid, LOW),
    (err) => err.info.code === 'ESRCH',
  );
});

test('what a lowered program starts is low too, and this process is not', onUnix, async (t) => {
  const child = spawn('/bin/sh', ['-c', 'read line; sleep 20 & echo $!; wait'], { stdio: ['pipe', 'pipe', 'ignore'], detached: true });
  t.after(() => process.kill(-child.pid, 'SIGKILL'));
  const before = os.getPriority();
  sessionBegan(child.pid, { kind: 'cli' });
  child.stdin.write('go\n');
  const [line] = await once(child.stdout, 'data');
  assert.deepEqual([os.getPriority(child.pid), os.getPriority(Number(String(line)))], [LOWERED, LOWERED]);
  assert.equal(os.getPriority(), before, 'the app itself stays where it was');
});

test('a run of the factory through the shell is low from its start', onUnix, async () => {
  const result = await runAtLowPriority({ binary: '/bin/sh', args: ['-c', 'sleep 0.3; ps -o nice= -p $$'], cwd: os.tmpdir(), env: process.env, launch: { shell: '/bin/sh' } });
  assert.deepEqual([result.code, Number(result.stdout.trim())], [0, LOWERED]);
});
