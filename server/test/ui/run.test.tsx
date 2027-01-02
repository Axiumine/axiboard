// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The start of the program: the command line, the engine, the screen, and the way out, on a made-up process.
import { createTestRenderer, type TestRendererSetup } from '@opentui/core/testing';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import type { Engine, RestartAsk } from '../../src/link/link';
import type { AskListener } from '../../src/link/window-wire';
import { RENDERER, run, type Program, type RunDeps } from '../../src/ui/run';
import { VIEWS as FILES } from '../../src/views/files/index';
import { VIEWS } from '../../src/views/terminal/index';
import { createDemoLink } from '../support/demo-data';
import { APART_MS, pass } from '../support/harness';
import { pressKey } from '../support/keys';

function program(argv: string[] = [], env: Record<string, string> = { TERM: 'xterm' }) {
  const out: string[] = [];
  const errors: string[] = [];
  const exits: number[] = [];
  const listeners = new Map<string, (...args: unknown[]) => void>();
  const writer =
    (into: string[]) =>
    (text: string): boolean => {
      into.push(text);
      return true;
    };
  const proc: Program = {
    argv: ['node', 'axiboard-server', ...argv],
    env,
    arch: 'x64',
    stdin: { isTTY: true, on: (event, listener) => listeners.set(`stdin ${event}`, listener) },
    stdout: { isTTY: true, write: writer(out) },
    stderr: { write: writer(errors) },
    on: (event, listener) => listeners.set(event, listener),
    exit: (code) => {
      exits.push(code);
    },
  };
  return { proc, out, errors, exits, send: (event: string, ...args: unknown[]) => listeners.get(event)?.(...args) };
}

const unused: Omit<RunDeps, 'proc'> = { version: '1.2.3', startEngine: () => assert.fail('no engine'), attach: () => assert.fail('no first window'), createRenderer: () => assert.fail('no screen'), views: VIEWS };

test('help, the version, a wrong argument and a terminal that cannot show it start nothing', async () => {
  const help = program(['--help']);
  await run({ ...unused, proc: help.proc });
  assert.match(help.out.join(''), /Usage: axiboard-server/);
  assert.deepEqual(help.exits, [0]);

  const version = program(['-v']);
  await run({ ...unused, proc: version.proc });
  assert.deepEqual([version.out.join(''), version.exits], ['1.2.3\n', [0]]);

  const wrong = program(['serve']);
  await run({ ...unused, proc: wrong.proc });
  assert.match(wrong.errors.join(''), /Unknown argument: serve/);
  assert.deepEqual(wrong.exits, [2]);

  const flag = program(['--nope']);
  await run({ ...unused, proc: flag.proc });
  assert.match(flag.errors.join(''), /Unknown argument: --nope/);
  assert.deepEqual(flag.exits, [2]);

  const dumb = program([], { TERM: 'dumb' });
  await run({ ...unused, proc: dumb.proc });
  assert.match(dumb.errors.join(''), /TERM is "dumb"/);
  assert.deepEqual(dumb.exits, [1]);
});

test('an engine that does not start says why, and the program ends', async () => {
  const { proc, out, errors, exits } = program();
  await run({ ...unused, proc, startEngine: () => Promise.reject(new Error('The desktop app has this data folder')) });
  assert.match(errors.join(''), /The desktop app has this data folder/);
  assert.deepEqual(exits, [1]);
  // The line that said it was starting is gone before the reason is written.
  assert.equal(out.join('').startsWith('Axiboard Server is starting…\r\u001b[2K'), true);
});

test('a signal while the engine starts leaves no line that says it is starting', async () => {
  const { proc, out, exits, send } = program();
  // What the terminal holds as the program leaves: the engine has not started yet.
  let left = '';
  await run({
    ...unused,
    proc,
    startEngine: async () => {
      send('SIGINT');
      await new Promise((resolve) => {
        setImmediate(resolve);
      });
      left = out.join('');
      throw new Error('stopped');
    },
  });
  assert.equal(left, 'Axiboard Server is starting…\r\u001b[2K');
  assert.equal(exits[0], 0);
});

test('what was warned as the program loaded is told before the engine takes the listeners', async (context) => {
  const heard: string[] = [];
  const hear = (): void => {
    heard.push('warning');
  };
  process.on('warning', hear);
  context.after(() => process.off('warning', hear));
  // As node:ffi does when OpenTUI is loaded: told on the next tick.
  process.emitWarning('made up', 'ExperimentalWarning');
  await run({
    ...unused,
    proc: program().proc,
    startEngine: () => {
      heard.push('engine');
      return Promise.reject(new Error('no engine here'));
    },
  });
  assert.deepEqual(heard, ['warning', 'engine']);
});

test('a screen that cannot be drawn says why on the terminal', async (context) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-run-'));
  context.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const { proc, errors, exits } = program();
  const engine: Engine = { link: createDemoLink(), version: '1.2.3', dataDir, stop: () => Promise.resolve() };
  await run({ ...unused, proc, startEngine: () => Promise.resolve(engine), createRenderer: () => Promise.reject(new Error('no terminal to draw on')) });
  assert.match(errors.join(''), /no terminal to draw on/);
  assert.deepEqual(exits, [1]);
});

async function started(context: TestContext, more: Partial<Engine> = {}, argv: string[] = [], deps: Partial<RunDeps> = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-run-'));
  context.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const made = program(argv);
  const stopped: number[] = [];
  const link = createDemoLink();
  const engine: Engine = {
    link,
    version: '1.2.3',
    dataDir,
    stop: () => {
      stopped.push(1);
      return Promise.resolve();
    },
    ...more,
  };
  const screen: { setup?: TestRendererSetup } = {};
  await run({
    ...unused,
    ...deps,
    proc: made.proc,
    startEngine: () => Promise.resolve(engine),
    createRenderer: async (config) => {
      made.proc.stderr.write('a warning of Node. ');
      screen.setup = await createTestRenderer({ ...config, width: 110, height: 24, kittyKeyboard: true });
      // As createCliRenderer does: a test renderer has no terminal set up, and takes no title without one.
      await screen.setup.renderer.setupTerminal();
      return screen.setup.renderer;
    },
  });
  const { setup } = screen;
  assert.ok(setup);
  // By the clock: the screen is given back when OpenTUI's native side says so, in its own time.
  const until = async (shows: () => boolean): Promise<void> => {
    const end = Date.now() + 60_000;
    while (Date.now() < end) {
      await new Promise((resolve) => {
        setTimeout(resolve, 5);
      });
      if (!setup.renderer.isDestroyed) await setup.renderOnce();
      if (shows()) return;
    }
    assert.fail(setup.renderer.isDestroyed ? 'nothing came after the end' : setup.captureCharFrame());
  };
  const press = async (...keys: string[]): Promise<void> => {
    for (const key of keys) {
      pass(APART_MS);
      pressKey(setup.mockInput, key);
      for (let round = 0; round < 5; round += 1) await until(() => true);
    }
  };
  return { ...made, link, dataDir, stopped, setup, until, press };
}

test('a frame that OpenTUI could not draw is said on the screen, and the prefix that tmux takes too', async (context) => {
  const shell = await started(context, {}, [], { outerPrefix: () => Promise.resolve('ctrl+]') });
  await shell.until(() => shell.setup.captureCharFrame().includes('tmux takes ctrl+] first'));
  // As OpenTUI writes it, through the guard of stderr (frame-guard.ts).
  shell.proc.stderr.write('[CliRenderer] Native frame render failed; waiting for the next render request\n');
  await shell.until(() => shell.setup.captureCharFrame().includes('The screen could not be drawn'));
  shell.send('SIGTERM');
  await shell.until(() => shell.exits.length > 0);
});

test('tmux is asked for its prefix before anything of the terminal is taken', async () => {
  const { proc, out } = program();
  const taken: string[] = [];
  await run({
    ...unused,
    proc,
    outerPrefix: () => {
      taken.push(out.join(''));
      return Promise.resolve(null);
    },
    startEngine: () => {
      taken.push('engine');
      return Promise.reject(new Error('no engine here'));
    },
  });
  assert.deepEqual(taken, ['', 'engine']);
});

test('it draws the shell, keeps other writers off the screen, and gives the screen back on a signal', async (context) => {
  assert.deepEqual([RENDERER.exitOnCtrlC, RENDERER.exitSignals], [false, []]);
  const shell = await started(context);
  await shell.until(() => shell.setup.captureCharFrame().includes('harbor-app'));
  const said = context.mock.method(console, 'error', () => undefined);
  shell.proc.stdout.write('stray words');
  // The start line was erased: the shell is not left with it when the program ends.
  assert.equal(shell.out.join(''), 'Axiboard Server is starting…\r\u001b[2K');
  assert.equal(fs.readFileSync(path.join(shell.dataDir, 'server', 'logs', 'interface.log'), 'utf8'), 'a warning of Node. stray words');
  assert.deepEqual(shell.errors, []);

  shell.send('uncaughtException', new Error('a lost row'));
  await shell.until(() => shell.setup.captureCharFrame().includes('Something went wrong: a lost row'));
  assert.equal(said.mock.callCount(), 1);

  shell.send('SIGTERM');
  await shell.until(() => shell.exits.length > 0);
  assert.deepEqual([shell.exits, shell.stopped, shell.setup.renderer.isDestroyed], [[0], [1], true]);
  shell.proc.stdout.write('after');
  assert.equal(shell.out.at(-1), 'after');
});

test('a second window that asks is shown over the page, until the program ends', async (context) => {
  const asks: { listener?: AskListener; stopped: number } = { stopped: 0 };
  const shell = await started(context, {
    onWindowAsk: (listener) => {
      asks.listener = listener;
      return () => {
        asks.stopped += 1;
      };
    },
  });
  await shell.until(() => shell.setup.captureCharFrame().includes('harbor-app'));
  asks.listener?.({ code: 'K7QF', answer: () => assert.fail('nobody answered') });
  await shell.until(() => shell.setup.captureCharFrame().includes('Its code: K7QF'));
  shell.send('SIGTERM');
  await shell.until(() => shell.exits.length > 0);
  assert.equal(asks.stopped, 1);
});

test('a newer version is told, with the command that installs it, which can be copied', async (context) => {
  const shell = await started(context);
  await shell.until(() => shell.setup.captureCharFrame().includes('harbor-app'));
  const copied: string[] = [];
  shell.setup.renderer.copyToClipboardOSC52 = (text) => copied.push(text) > 0;
  shell.link.answer('updater-state', { mode: 'manual', phase: 'available', version: '1.3.0', details: 'docker pull it' });
  shell.link.emit('updater-event');
  await shell.until(() => shell.setup.captureCharFrame().includes('↑ 1.3.0 is out'));
  assert.match(shell.setup.captureCharFrame(), /Axiboard Server 1\.3\.0 is out: the status line says how to have it/);
  await shell.press('ctrl+]', 'space');
  for (const letter of 'update') await shell.press(letter);
  await shell.press('return');
  await shell.until(() => shell.setup.captureCharFrame().includes('docker pull it'));
  await shell.press('return');
  assert.deepEqual(copied, ['docker pull it']);
  shell.send('SIGTERM');
  await shell.until(() => shell.exits.length > 0);
});

/** An engine that keeps the listener of a restart. */
function restarting() {
  const heard: { listener?: (asked: RestartAsk) => void; stopped: number } = { stopped: 0 };
  const onRestart: NonNullable<Engine['onRestart']> = (listener) => {
    heard.listener = listener;
    return () => {
      heard.stopped += 1;
    };
  };
  return { heard, onRestart };
}

test('a restart stops the engine, then the program becomes the new version as it was started', async (context) => {
  const { heard, onRestart } = restarting();
  const shell = await started(context, { onRestart });
  await shell.until(() => shell.setup.captureCharFrame().includes('harbor-app'));
  const became: unknown[][] = [];
  Object.assign(shell.proc, { execve: (...args: unknown[]) => became.push([shell.stopped.length, ...args]) });
  // What the engine changes of the environment after the start is not handed on.
  Object.assign(shell.proc.env, { AXIBOARD_MADE_UP: '1' });
  const restart = { version: '1.3.0', launcher: '/made/up/current/bin/axiboard-server', goBack: 'sh go-back --back' };
  heard.listener?.({ version: '1.3.0', install: () => Promise.resolve(null), stay: () => assert.fail('nothing is unsaved') });
  heard.listener?.({ version: '1.3.0', install: () => Promise.resolve(restart), stay: () => assert.fail('nothing is unsaved') });
  await shell.until(() => shell.exits.length > 0);
  assert.deepEqual(became, [[1, restart.launcher, [restart.launcher], { TERM: 'xterm' }]]);
  assert.match(shell.out.join(''), /Restarting into Axiboard Server 1\.3\.0\. If it does not start, this goes back: sh go-back --back\n/);
  assert.deepEqual([heard.stopped, shell.setup.renderer.isDestroyed], [1, true]);
});

test('a terminal that can no longer be read ends the program in order, and is no error', async (context) => {
  const shell = await started(context);
  await shell.until(() => shell.setup.captureCharFrame().includes('harbor-app'));
  shell.send('stdin error');
  shell.send('stdin end');
  await shell.until(() => shell.exits.length > 0);
  assert.deepEqual([shell.exits, shell.stopped, shell.errors], [[0], [1], []]);
});

test('the prefix it saves is kept for the next start, and quit ends in order', async (context) => {
  const shell = await started(context);
  await shell.until(() => shell.setup.captureCharFrame().includes('harbor-app'));
  await shell.press('ctrl+]', 'space');
  for (const letter of 'prefix key') await shell.press(letter === ' ' ? 'space' : letter);
  await shell.press('return', 'return');
  await shell.until(() => shell.setup.captureCharFrame().includes('The prefix is now'));
  await shell.press('ctrl+]', 'q', 'y');
  await shell.until(() => shell.exits.length > 0);
  // What waited to be written is written as the program ends.
  assert.match(fs.readFileSync(path.join(shell.dataDir, 'server', 'interface.json'), 'utf8'), /ctrl\+]/);
  assert.deepEqual([shell.exits, shell.stopped], [[0], [1]]);
});

test('coming back opens the editor that was in front', async (context) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-left-'));
  context.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dataDir, 'server'));
  fs.writeFileSync(path.join(dataDir, 'server', 'interface.json'), JSON.stringify({ 'shell.place': { viewId: 'files.editor', target: { projectId: 'harbor' } } }));
  const shell = await started(context, { dataDir }, [], { views: [...VIEWS, ...FILES] });
  await shell.until(() => shell.setup.captureCharFrame().includes('Choose a file in Files.'));
  // The list of files is under it: escape leads there.
  await shell.press('tab', 'escape');
  await shell.until(() => !shell.setup.captureCharFrame().includes('Choose a file in Files.'));
  shell.send('SIGTERM');
  await shell.until(() => shell.exits.length === 1);
});

test('files named on the command line join the Opened files list and open', async (context) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-files-'));
  context.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const file = path.join(folder, 'notes.txt');
  fs.writeFileSync(file, 'tide');
  const link = createDemoLink();
  link.answer('add-opened-files', { opened: [], pinned: [], added: [file] });
  const shell = await started(context, { link }, [path.relative(process.cwd(), file)]);
  await shell.until(() => link.callsOf('add-opened-files').length === 1);
  assert.deepEqual(link.callsOf('add-opened-files'), [[[file]]]);
  shell.send('SIGTERM');
  await shell.until(() => shell.exits.length === 1);
});
