// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The voice's channels through the real Link: each reaches its method of the engine's door, with what comes checked as
// the window's handlers check it, and none reaches a handler of the window. Its events arrive, and a command of the app
// is asked of the first window alone.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BrowserWindow } from '../../src/electron/window';
import type { ComputerVoice } from '../../src/engine/desktop.cjs';
import { createLink, type LinkParts } from '../../src/engine/link';
import type { ComputerMethod } from '../../src/link/computer-methods';

/** Every method of a door, as the handler gives it: the overload says it is one, as the engine's is. */
function doorOf(handler: ProxyHandler<object>): ComputerVoice;
function doorOf(handler: ProxyHandler<object>): unknown {
  return new Proxy({}, handler);
}

/** A door that keeps what it is asked and answers the name of its method. */
function door(): { voice: ComputerVoice; asked: unknown[][] } {
  const asked: unknown[][] = [];
  const voice = doorOf({
    get:
      (_target, name) =>
      (...given: unknown[]) => {
        asked.push([name, ...given]);
        return String(name);
      },
  });
  return { voice, asked };
}

function setup(parts: Partial<LinkParts> = {}) {
  const sinks = new Set<(channel: string, args: unknown[]) => void>();
  const made = createLink({
    api: { call: () => Promise.resolve({ result: null }), capabilities: () => [], forwardsEvent: () => false },
    addSink: (sink) => {
      sinks.add(sink);
      return () => sinks.delete(sink);
    },
    getHandler: () => {
      throw new Error('no handler of the window is asked for the voice');
    },
    forPhones: (_channel, args) => args,
    onClientClosed: () => undefined,
    desktopName: 'box',
    startOtherCli: () => Promise.resolve({ error: 'none' }),
    firstSteps: () => ({ show: () => null, end: () => undefined }),
    bypassNotice: () => ({ isDue: () => false, keep: () => undefined }),
    log: { error: () => undefined },
    choosing: (_file, run) => run(),
    ...parts,
  });
  const events: string[] = [];
  made.link.onEvent(({ event }) => events.push(event));
  const emit = (channel: string): void => {
    for (const sink of sinks) sink(channel, [1]);
  };
  return { ...made, events, emit };
}

const EXACT = { id: 'p', revision: 2, hash: 'h', where: 'left out' };
const PLAN = { id: 'p', revision: 2, hash: 'h' };
const NONE = { id: '', revision: 0, hash: '' };

/** The channel, what is sent over it, and what the door is then asked. */
const CASES: readonly (readonly [ComputerMethod, readonly unknown[], readonly unknown[]])[] = [
  ['get-voice-turns', [], ['turns']],
  ['say-to-voice', ['open it', 7], ['say', 'open it', 7]],
  ['say-to-voice', [12, 'soon'], ['say', '', 0]],
  ['pick-for-voice', [3, 2], ['pick', 3, 2]],
  ['voice-list-in-sight', [3, true], ['listInSight', 3, true]],
  ['voice-list-in-sight', [3, 'yes'], ['listInSight', 3, false]],
  ['stop-voice-thinking', [], ['stopThinking']],
  ['answer-app-command', [4, 'in-sidebar'], ['answerCommand', 4, 'in-sidebar']],
  ['get-voice-board', [], ['board']],
  ['voice-plan-in-sight', [EXACT, true], ['planInSight', PLAN, true]],
  ['voice-plan-in-sight', [null, false], ['planInSight', NONE, false]],
  ['approve-voice-plan', [EXACT, 'do-it'], ['approve', PLAN, 'do-it']],
  ['approve-voice-plan', [PLAN, 'guide'], ['approve', PLAN, 'guide']],
  ['act-on-voice-plan', [{ act: 'stop' }], ['act', { act: 'stop' }]],
  ['get-voice-thinkers', [], ['thinkers']],
  ['disallow-voice-thinker', ['codex'], ['disallow', 'codex']],
  ['get-speech', [], ['speech']],
  ['download-speech-engine', ['a'], ['downloadEngine', 'a']],
  ['cancel-speech-download', ['a'], ['cancelDownload', 'a']],
  ['delete-speech-engine', ['a'], ['deleteEngine', 'a']],
  ['use-speech-engine', ['a'], ['useEngine', 'a']],
  ['get-local-model', [], ['localModel']],
  ['download-local-model', ['m'], ['downloadModel', 'm']],
  ['cancel-local-model-download', [], ['cancelModelDownload']],
  ['try-local-model', [], ['tryModel']],
];

test('every channel of the voice, of its speech engines, of its model and of who thinks for it reaches the door', async () => {
  const { voice, asked } = door();
  const { raw, close } = setup({ voice });
  for (const [channel, sent, wanted] of CASES) {
    asked.length = 0;
    await raw.computer(channel, [...sent]);
    assert.deepEqual(asked, [[...wanted]], channel);
  }
  asked.length = 0;
  assert.equal(await raw.computer('approve-voice-plan', [PLAN, 'click']), 'It was not done.');
  assert.deepEqual(asked, []);
  close();
});

test('with no door the channels are not there', async () => {
  const { link, close } = setup();
  await assert.rejects(link.computer('get-voice-board'), /^Error: Not available on this computer: get-voice-board$/);
  close();
});

const EVENTS = ['voice-turns-changed', 'voice-board-changed', 'voice-thinkers-changed', 'local-model-changed'];

test('the events of the voice come, and a command of the app goes to the first window alone', () => {
  const window = new BrowserWindow();
  const first = setup();
  const second = setup({ buffered: () => 0 });
  for (const channel of EVENTS) first.emit(channel);
  window.webContents.send('app-command-asked', 1, { kind: 'settings', until: 0 });
  assert.deepEqual(first.events, [...EVENTS, 'app-command-asked']);
  assert.deepEqual(second.events, []);
  first.close();
  second.close();
  window.destroy();
});
