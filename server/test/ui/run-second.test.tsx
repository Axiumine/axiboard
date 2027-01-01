// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A second window (--attach): drawn on the engine of the first, it writes none of its choices and ends with it.
import { createTestRenderer, type TestRendererSetup } from '@opentui/core/testing';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import type { Engine } from '../../src/link/link';
import { quitText } from '../../src/ui/quit-text';
import { run, type Program } from '../../src/ui/run';
import { VIEWS } from '../../src/views/terminal/index';
import { createDemoLink } from '../support/demo-data';
import { pressKey } from '../support/keys';

/** The first window was left on a terminal. */
const KEPT = '{"made.up":1,"shell.place":{"viewId":"terminal.live","target":{"sessionId":"s1"}}}';

function program(env: Record<string, string> = { TERM: 'xterm' }) {
  const out: string[] = [];
  const errors: string[] = [];
  const exits: number[] = [];
  const heard = new Map<string, () => void>();
  const proc: Program = {
    argv: ['node', 'axiboard-server', '--attach'],
    env,
    arch: 'x64',
    stdin: { isTTY: true, on: () => undefined },
    stdout: {
      isTTY: true,
      write: (text) => {
        out.push(text);
        return true;
      },
    },
    stderr: {
      write: (text) => {
        errors.push(text);
        return true;
      },
    },
    on: (event, listener) => heard.set(event, listener),
    exit: (code) => {
      exits.push(code);
    },
  };
  return { proc, out, errors, exits, heard };
}

/** The second window of a made-up first one, on a data folder that holds the first one's choices. */
async function second(context: TestContext) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-second-'));
  context.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const stored = path.join(dataDir, 'server', 'interface.json');
  fs.mkdirSync(path.dirname(stored), { recursive: true });
  fs.writeFileSync(stored, KEPT);
  const first = { ended: (): void => assert.fail('nobody listens for the end of the first window') };
  const demo = createDemoLink();
  const asked: string[][] = [];
  const engine: Engine = {
    link: { ...demo, second: true },
    version: '1.2.3',
    dataDir,
    onEnd: (listener) => {
      first.ended = listener;
    },
    stop: () => Promise.resolve(),
  };
  const made = program();
  const screen: { setup?: TestRendererSetup } = {};
  await run({
    proc: made.proc,
    version: '1.2.3',
    startEngine: () => assert.fail('a second window starts no engine'),
    attach: (dataDir, version, told) => {
      asked.push([dataDir, version]);
      told('K7QF');
      return Promise.resolve(engine);
    },
    views: VIEWS,
    watchUpdates: () => () => undefined,
    createRenderer: async (config) => {
      screen.setup = await createTestRenderer({ ...config, width: 110, height: 24, kittyKeyboard: true });
      await screen.setup.renderer.setupTerminal();
      return screen.setup.renderer;
    },
  });
  const { setup } = screen;
  assert.ok(setup);
  return { ...made, setup, stored, first, demo, asked };
}

/** By the clock: the screen is given back when OpenTUI's native side says so, in its own time. */
async function until(setup: TestRendererSetup, shows: () => boolean): Promise<void> {
  const end = Date.now() + 10_000;
  while (Date.now() < end) {
    await new Promise((resolve) => {
      setTimeout(resolve, 5);
    });
    if (!setup.renderer.isDestroyed) await setup.renderOnce();
    if (shows()) return;
  }
  assert.fail(setup.renderer.isDestroyed ? 'nothing came after the end' : setup.captureCharFrame());
}

test('quitting it takes nothing with it, and says so', async () => {
  assert.equal(await quitText({ ...createDemoLink(), second: true }), 'This window closes. Axiboard Server goes on in the first one.');
});

test('it looks for the first window in the data folder the program was given', async () => {
  const asked: string[] = [];
  const made = program({ TERM: 'xterm', AXIBOARD_DATA_DIR: 'made-up' });
  await run({
    proc: made.proc,
    version: '1.2.3',
    startEngine: () => assert.fail('a second window starts no engine'),
    attach: (dataDir) => {
      asked.push(dataDir);
      return Promise.reject(new Error('No Axiboard Server runs'));
    },
    views: VIEWS,
    watchUpdates: () => () => undefined,
    createRenderer: () => assert.fail('no screen'),
  });
  assert.deepEqual([asked, made.exits], [[path.resolve('made-up')], [1]]);
  assert.match(made.errors.join(''), /No Axiboard Server runs/);
});

test('from inside a session of Axiboard’s it is refused at once, with the reason', async () => {
  for (const mark of ['AXIBOARD_SERVER_SESSION', 'AXIBOARD_MCP_TOKEN_0a']) {
    const made = program({ TERM: 'xterm', [mark]: '1' });
    await run({
      proc: made.proc,
      version: '1.2.3',
      startEngine: () => assert.fail('a second window starts no engine'),
      attach: () => assert.fail('the first window is not asked'),
      views: VIEWS,
      watchUpdates: () => () => undefined,
      createRenderer: () => assert.fail('no screen'),
    });
    assert.deepEqual(made.exits, [1]);
    assert.match(made.errors.join(''), /inside one of Axiboard's sessions/);
  }
});

test('it draws on the engine of the first window, keeps nothing and ends with it', async (context) => {
  const { setup, first, exits, errors, out, stored, demo, asked, heard } = await second(context);
  assert.deepEqual(asked, [[path.join(os.homedir(), '.axiboard'), '1.2.3']]);
  // What it said while it waited for the yes.
  assert.match(out.join(''), /Say yes in the first window: it asks there about the code K7QF\.\n.*tmux attach/);
  // A signal that would open Node's inspector does nothing.
  assert.ok(heard.has('SIGUSR1'));
  heard.get('SIGUSR1')?.();
  await until(setup, () => setup.captureCharFrame().includes('harbor-app'));
  // Hiding the side bar is a choice the first window would keep.
  pressKey(setup.mockInput, 'ctrl+]');
  pressKey(setup.mockInput, 't');
  await until(setup, () => true);
  first.ended();
  await until(setup, () => exits.length > 0);
  assert.deepEqual(exits, [0]);
  assert.match(errors.join(''), /The first window of Axiboard Server ended: this one closed\./);
  assert.equal(fs.readFileSync(stored, 'utf8'), KEPT);
  // It did not open where the first window is: that terminal keeps its size.
  assert.deepEqual(demo.callsOf('fit-terminal'), []);
});
