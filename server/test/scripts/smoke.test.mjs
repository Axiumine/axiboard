// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/smoke.mjs, with a terminal that is a stand-in: what a good run shows, and each way it can fail.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { drawn, environment, faults, main, plain, processesOf, smoke, until } from '../../scripts/smoke.mjs';

const SCRIPT = fileURLToPath(new URL('../../scripts/smoke.mjs', import.meta.url));
const ENTER = '\u001b[?1049h';
const LEAVE = '\u001b[?1049l';
const STTY = '500:5:bf:8a3b:3:1c:7f:15:4:0:1:0:11:13:1a:0:12:f';
const SCREEN = `${STTY}\r\n${ENTER}\u001b[1;1H\u001b[38;2;1;2;3m≡ Axiboard\u001b[0m`;
const END = `${LEAVE}exit=0\r\n${STTY}\r\n`;

function temp(t) {
  const folder = mkdtempSync(join(tmpdir(), 'axiboard-smoke-test-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

test('the text of a screen is read without its sequences', () => {
  assert.equal(plain('\u001b]0;title\u0007a\u001b[2Jb\u001b[38;2;1;2;3mc'), 'abc');
  assert.equal(drawn(SCREEN), true);
  assert.equal(drawn('Axiboard before the screen' + ENTER), false);
  assert.equal(drawn('Axiboard'), false);
  // The path of a crash has the product's name in it: that is not the shell.
  assert.equal(drawn(`${ENTER}Error at /opt/Axiboard-Server/app/dist/out/tui/index.mjs`), false);
});

test('a view that failed and a stack trace are faults, though the shell is up', () => {
  assert.deepEqual(faults(`${SCREEN}This view failed: boom${END}`), ['a view of the first screen failed']);
  assert.deepEqual(faults(`${SCREEN}${LEAVE}TypeError: x\r\n    at start (file:///opt/Axiboard-Server/app/dist/out/tui/index.mjs:12:7)\r\nexit=0\r\n${STTY}\r\n`), ['it printed a stack trace']);
  // A time on the screen is no frame.
  assert.deepEqual(faults(`${SCREEN}${LEAVE}exit=0\r\nlast run at 2026-12-29 14:00:00 by me\r\n${STTY}\r\n`), []);
});

test('a good run has no fault; each thing missing is said', () => {
  assert.deepEqual(faults(SCREEN + END), []);
  assert.equal(faults(SCREEN).length, 3);
  assert.deepEqual(faults(`${SCREEN}${LEAVE}exit=0\r\n500:0:${STTY}\r\n`), ['the terminal was not given back as it was']);
  assert.deepEqual(faults(`${ENTER}exit=0${LEAVE}`), ['the terminal was not given back as it was']);
});

test('the server has no display, and a home of its own', () => {
  const env = environment('/h', { DISPLAY: ':0', WAYLAND_DISPLAY: 'w', XDG_SESSION_TYPE: 'x11', PATH: '/bin' });
  assert.deepEqual(env, { PATH: '/bin', HOME: '/h', AXIBOARD_DATA_DIR: '/h/data', TERM: 'xterm-256color', SHELL: '/bin/sh' });
  assert.equal(environment('/h').HOME, '/h');
});

test('processes are found by an argument of their command line', (t) => {
  const proc = temp(t);
  for (const [pid, line] of [
    ['1', 'node\0/a/index.mjs\0'],
    ['2', 'node\0/b/index.mjs\0'],
    ['self', 'node\0/a/index.mjs\0'],
  ]) {
    mkdirSync(join(proc, pid));
    writeFileSync(join(proc, pid, 'cmdline'), line);
  }
  // One that ended between the listing and the reading.
  mkdirSync(join(proc, '3'));
  assert.deepEqual(processesOf('/a/index.mjs', proc), ['1']);
  assert.deepEqual(processesOf('/b', proc), ['2']);
  assert.deepEqual(processesOf('/no/such/entry'), []);
});

test('a wait ends when what it waits for comes, or says what did not', async () => {
  let asked = 0;
  await until(() => ++asked > 2, 'never', { step: 1 });
  assert.equal(asked, 3);
  let time = 0;
  await assert.rejects(
    until(() => false, 'too late', { limit: 10, pause: async () => (time += 6), now: () => time }),
    /too late/,
  );
});

/** A terminal that shows `first`, and on SIGTERM `last` and ends; `early` ends it at once. */
function terminal({ first = SCREEN, last = END, early = false } = {}) {
  const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), killed: [] });
  child.kill = (signal) => child.killed.push(signal);
  const signals = [];
  const options = {
    spawnIt: (program, args) => {
      assert.equal(program, 'script');
      assert.match(args[1], /stty -g; '.*\/bin\/axiboard-server'; echo "exit=\$\?"; stty -g/);
      setImmediate(() => {
        child.stdout.emit('data', first);
        if (early) child.emit('close');
      });
      return child;
    },
    // The program itself, and the herdr-core of the test's home, which outlives it.
    find: (what) => (what.endsWith('index.mjs') ? ['42'] : ['77']),
    kill: (pid, signal) => {
      signals.push([pid, signal]);
      if (signal === 'SIGTERM') {
        child.stdout.emit('data', last);
        child.emit('close');
      }
    },
    settleMs: 0,
    limits: { step: 1, limit: 200 },
  };
  return { options, signals, child };
}

test('it starts, draws, is stopped and gives the terminal back', async (t) => {
  const { options, signals } = terminal();
  await smoke(temp(t), options);
  assert.deepEqual(signals, [
    [42, 'SIGTERM'],
    [77, 'SIGKILL'],
  ]);
});

test('no first screen, an end by itself and a bad end all fail, with the screen', async (t) => {
  const root = temp(t);
  for (const [run, said] of [
    [terminal({ first: 'error: it broke' }), /no first screen[\S\s]*it broke/],
    [terminal({ early: true }), /it ended by itself/],
    [terminal({ last: 'exit=1' }), /did not exit with status 0; it did not leave the alternate screen/],
  ]) {
    await assert.rejects(smoke(root, run.options), said);
    assert.deepEqual(run.signals.slice(-2), [
      [42, 'SIGKILL'],
      [77, 'SIGKILL'],
    ]);
    assert.deepEqual(run.child.killed, ['SIGKILL']);
  }
});

test('a computer without ps fails before anything starts', async (t) => {
  const { options, signals } = terminal();
  await assert.rejects(smoke(temp(t), { ...options, env: { PATH: '/no/such/folder' } }), /ps is missing/);
  await assert.rejects(smoke(temp(t), { ...options, env: {} }), /ps is missing/);
  assert.deepEqual(signals, []);
});

test('with the real terminal, a launcher that draws nothing fails', async (t) => {
  const root = temp(t);
  mkdirSync(join(root, 'bin'));
  writeFileSync(join(root, 'bin', 'axiboard-server'), '#!/bin/sh\nexit 3\n', { mode: 0o755 });
  await assert.rejects(smoke(root, { limits: { step: 20, limit: 5000 } }), /it ended by itself|no first screen/);
});

test('the command runs on the folder given, or this one, and says it went well', async () => {
  const ran = [];
  const said = [];
  const given = { run: async (root) => ran.push(root), log: (line) => said.push(line), err: assert.fail };
  assert.equal(await main(['/r'], given), 0);
  assert.equal(await main([], given), 0);
  assert.deepEqual(ran, ['/r', process.cwd()]);
  assert.equal(said.length, 2);
  const wrong = [];
  const run = async () => {
    throw new Error('no first screen');
  };
  assert.equal(await main([], { run, log: assert.fail, err: (error) => wrong.push(error.message) }), 1);
  assert.deepEqual(wrong, ['no first screen']);
});

test('a folder that is not there stops the script', () => {
  const run = spawnSync(process.execPath, [SCRIPT, '/no/such/folder'], { encoding: 'utf8' });
  assert.equal(run.status, 1);
});
