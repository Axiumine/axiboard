// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The program's own dashboard in a terminal (src/main/merge-queue/dashboard.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createDashboards } = require('../src/main/merge-queue/dashboard');

function fakePty() {
  const made = [];
  return {
    made,
    spawn(file, args, options) {
      const child = {
        file,
        args,
        options,
        written: [],
        sizes: [],
        killed: 0,
        onData(listener) {
          child.data = listener;
        },
        onExit(listener) {
          child.exit = listener;
        },
        write: (data) => {
          child.written.push(data);
        },
        resize: (cols, rows) => {
          child.sizes.push([cols, rows]);
        },
        kill: () => {
          child.killed += 1;
          if (child.gone) throw new Error('gone');
        },
      };
      made.push(child);
      return child;
    },
  };
}

function world(more = {}) {
  const pty = fakePty();
  const emitted = [];
  const dashboards = createDashboards({
    pty,
    emit: (...args) => emitted.push(args),
    program: () => '/bin/git-mq',
    env: { PATH: '/usr/bin', HOME: '/home/x', NO_COLOR: '1', GIT_DIR: '/elsewhere', GIT_MQ_UI_READ_ONLY: '0' },
    ...more,
  });
  return { pty, emitted, dashboards };
}

test('it runs the dashboard of the repository, read only, with colours, and carries the terminal both ways', () => {
  const { pty, emitted, dashboards } = world();
  const { id } = dashboards.open('/repo', { cols: 100, rows: 30 });
  const [child] = pty.made;
  assert.deepEqual([child.file, child.args, child.options.cwd, child.options.cols, child.options.rows, child.options.name], ['/bin/git-mq', ['ui'], '/repo', 100, 30, 'xterm-256color']);
  const { env } = child.options;
  assert.deepEqual([env.GIT_MQ_UI_READ_ONLY, env.TERM, env.NO_COLOR, env.FORCE_COLOR, env.CLICOLOR, env.GIT_DIR], ['1', 'xterm-256color', undefined, undefined, undefined, undefined]);
  child.data('hello');
  dashboards.input(id, 'q');
  dashboards.resize(id, { cols: 80, rows: 24 });
  dashboards.resize(id, { cols: 1, rows: 100_000 });
  dashboards.resize(id, { cols: 'no', rows: null });
  dashboards.input(id, 42);
  dashboards.input('other', 'x');
  dashboards.resize('other', { cols: 80, rows: 24 });
  dashboards.close('other');
  assert.deepEqual(child.written, ['q']);
  assert.deepEqual(child.sizes, [
    [80, 24],
    [20, 200],
    [80, 24],
  ]);
  assert.deepEqual(emitted, [['merge-queue-dashboard-data', id, 'hello']]);
  child.exit({ exitCode: 0 });
  assert.deepEqual(emitted.at(-1), ['merge-queue-dashboard-exit', id]);
  dashboards.input(id, 'x');
  assert.deepEqual(child.written, ['q']);
});

test('a closed one is ended and says no more; all go at the quit', () => {
  const { pty, emitted, dashboards } = world();
  const first = dashboards.open('/repo', undefined);
  dashboards.open('/repo', { cols: 90, rows: 20 });
  assert.deepEqual([pty.made[0].options.cols, pty.made[0].options.rows], [80, 24]);
  dashboards.close(first.id);
  pty.made[0].exit({ exitCode: 1 });
  assert.deepEqual([pty.made[0].killed, emitted], [1, []]);
  pty.made[1].gone = true;
  dashboards.closeAll();
  dashboards.closeAll();
  assert.equal(pty.made[1].killed, 1);
});

test('there is a limit to how many run, and why none starts is said', () => {
  const { dashboards } = world();
  for (let i = 0; i < 8; i++) assert.ok(dashboards.open('/repo', {}).id);
  assert.match(dashboards.open('/repo', {}).error, /Too many/);
  assert.match(world({ program: () => null }).dashboards.open('/repo', {}).error, /not installed/);
  const broken = world({
    pty: {
      spawn: () => {
        throw new Error('no pty');
      },
    },
  });
  assert.deepEqual(broken.dashboards.open('/repo', {}), { error: 'The dashboard could not start: no pty' });
});

test('with the terminals of the app, a real program runs and ends', { skip: process.platform === 'win32' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mq-ui-'));
  const program = path.join(dir, 'git-mq');
  fs.writeFileSync(program, '#!/bin/sh\necho "ro=$GIT_MQ_UI_READ_ONLY $1"\n', { mode: 0o700 });
  let text = '';
  let ended;
  const done = new Promise((resolve) => {
    ended = resolve;
  });
  const dashboards = createDashboards({
    program: () => program,
    emit: (channel, _id, data) => {
      if (channel === 'merge-queue-dashboard-exit') ended();
      else text += data;
    },
  });
  assert.ok(dashboards.open(dir, { cols: 80, rows: 24 }).id);
  await done;
  assert.match(text, /ro=1 ui/);
});
