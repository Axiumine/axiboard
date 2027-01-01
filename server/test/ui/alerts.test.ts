// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the terminal is told of: each notification the engine shows, with the bell, and how many sessions wait.
import { createTestRenderer, type TestRendererSetup } from '@opentui/core/testing';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import type { Alert, Engine } from '../../src/link/link';
import { tellAlerts, TITLE } from '../../src/ui/alerts';
import { run, type Program } from '../../src/ui/run';
import { VIEWS } from '../../src/views/terminal/index';
import { createDemoLink } from '../support/demo-data';
import { createFakeLink, type Answers } from '../support/fake-link';

const turn = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

interface Surroundings {
  readonly hears?: boolean;
  readonly shows?: boolean;
  readonly env?: NodeJS.ProcessEnv;
}

function setup(answers: Answers = {}, { hears = true, shows = true, env = {} }: Surroundings = {}) {
  const link = createFakeLink(answers);
  const listeners = new Set<(alert: Alert) => void>();
  const onAlert = (listener: (alert: Alert) => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  const engine: Engine = { link, version: '1.0.0', dataDir: '/nowhere', stop: () => Promise.resolve(), ...(hears ? { onAlert } : {}) };
  const said: string[][] = [];
  const titles: string[] = [];
  const written: string[] = [];
  let gone = false;
  const terminal = {
    // False, as OpenTUI answers where it knows no way to show it.
    triggerNotification: (message: string, title: string) => said.push([title, message]) > 0 && shows,
    setTerminalTitle: (title: string) => {
      // As OpenTUI does once its terminal is lost.
      if (gone) throw new Error('NativeSession is closing or disposed');
      titles.push(title);
    },
  };
  const lose = (): void => {
    gone = true;
  };
  const stop = tellAlerts(engine, terminal, { write: (text) => written.push(text) }, env);
  const raise = (alert: Alert): void => {
    for (const listener of listeners) listener(alert);
  };
  return { link, listeners, said, titles, written, raise, stop, lose };
}

test('each notification is asked of the terminal on one plain line, with the bell', async () => {
  const { said, written, raise, stop, listeners } = setup({ 'get-session-notices': { ready: [], attention: [] } });
  raise({ title: 'Fix the \u001b[31mlogin\u001b[0m', body: 'Run the tests?\n\u0007  Yes or no' });
  assert.deepEqual(said, [['Fix the login', 'Run the tests? Yes or no']]);
  assert.deepEqual(written, ['\u0007']);
  await turn();
  stop();
  assert.equal(listeners.size, 0);
});

test('inside tmux, where no way to show it is known, it goes wrapped for tmux to pass on', () => {
  const alert = { title: 'Fix the \u001b[31mlogin\u001b[0m', body: 'Finished' };
  const bell = '\u0007';
  const wrapped = '\u001bPtmux;\u001b\u001b]9;Fix the login: Finished\u0007\u001b\\';
  const inTmux = { TMUX: '/tmp/tmux-1000/axiboard,7,0' };
  const cases = [
    { shows: false, env: inTmux, written: [wrapped, bell] },
    { shows: true, env: inTmux, written: [bell] },
    { shows: false, env: {}, written: [bell] },
  ];
  for (const { shows, env, written } of cases) {
    const told = setup({}, { shows, env });
    told.raise(alert);
    assert.deepEqual(told.written, written);
    told.stop();
  }
});

test('words that begin with a digit are not read as a command of OSC 9', () => {
  const told = setup({}, { shows: false, env: { TMUX: '/tmp/tmux-1000/axiboard,7,0' } });
  told.raise({ title: '4;1;50', body: 'Finished' });
  assert.equal(told.written[0], '\u001bPtmux;\u001b\u001b]9; 4;1;50: Finished\u0007\u001b\\');
  told.stop();
});

test('the title says how many sessions wait, each once, as the marks change', async () => {
  const { link, titles, stop } = setup({ 'get-session-notices': { ready: ['a'], attention: ['a', 'b'] } });
  assert.deepEqual(titles, [TITLE]);
  await turn();
  assert.equal(titles.at(-1), `(2) ${TITLE}`);
  link.emit('session-notices-changed', { ready: ['c'], attention: [] });
  assert.equal(titles.at(-1), `(1) ${TITLE}`);
  link.emit('projects-changed', 'sessions');
  assert.equal(titles.length, 3);
  stop();
  assert.equal(titles.at(-1), TITLE);
  assert.equal(link.listeners(), 0);
});

test('an answer that comes after a newer word, or after the end, changes nothing', async () => {
  const late = setup({ 'get-session-notices': { ready: ['a', 'b'], attention: [] } });
  late.link.emit('session-notices-changed', { ready: [], attention: ['c'] });
  await turn();
  assert.equal(late.titles.at(-1), `(1) ${TITLE}`);
  late.stop();

  const over = setup({ 'get-session-notices': { ready: ['a'], attention: [] } });
  over.stop();
  await turn();
  assert.deepEqual(over.titles, [TITLE, TITLE]);
});

test('an engine with no notifications, and marks that cannot be read, leave the title plain', async () => {
  const { titles, written, stop } = setup({}, { hears: false });
  await turn();
  assert.deepEqual([titles, written], [[TITLE], []]);
  stop();
});

test('a terminal that is gone takes no title, and the end goes on', () => {
  const { link, listeners, stop, lose } = setup();
  lose();
  stop();
  assert.deepEqual([link.listeners(), listeners.size], [0, 0]);
});

test('the program rings the bell past the guard of its output', async (context) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-alerts-'));
  context.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const out: string[] = [];
  const exits: number[] = [];
  const signals = new Map<string, () => void>();
  const write = (text: string): boolean => out.push(text) > 0;
  const proc: Program = {
    argv: ['node', 'axiboard-server'],
    env: { TERM: 'xterm' },
    arch: 'x64',
    stdin: { isTTY: true, on: () => undefined },
    stdout: { isTTY: true, write },
    stderr: { write: () => true },
    on: (event, listener) => signals.set(event, listener),
    exit: (code) => {
      exits.push(code);
    },
  };
  const heard: ((alert: Alert) => void)[] = [];
  const engine: Engine = {
    link: createDemoLink(),
    version: '1.2.3',
    dataDir,
    stop: () => Promise.resolve(),
    onAlert: (listener) => {
      heard.push(listener);
      return () => heard.splice(0);
    },
  };
  const screen: { setup?: TestRendererSetup } = {};
  await run({
    proc,
    version: '1.2.3',
    startEngine: () => Promise.resolve(engine),
    attach: () => assert.fail('no first window'),
    createRenderer: async (config) => {
      screen.setup = await createTestRenderer({ ...config, width: 80, height: 24 });
      await screen.setup.renderer.setupTerminal();
      return screen.setup.renderer;
    },
    views: VIEWS,
    watchUpdates: () => () => undefined,
  });
  assert.equal(heard.length, 1);
  for (const listener of heard) listener({ title: 'Fix the login', body: 'Finished' });
  assert.equal(out.at(-1), '\u0007');
  signals.get('SIGTERM')?.();
  // By the clock: OpenTUI gives the screen back in its own time.
  const end = Date.now() + 10_000;
  while (exits.length === 0 && Date.now() < end) {
    await new Promise((resolve) => {
      setTimeout(resolve, 5);
    });
    if (screen.setup?.renderer.isDestroyed === false) await screen.setup.renderOnce();
  }
  assert.deepEqual([exits, heard], [[0], []]);
});
