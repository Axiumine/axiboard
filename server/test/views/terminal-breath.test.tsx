// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A key of a view brings the keyboard into a session's terminal: what is written there was typed for the view, and a
// session that waits for an answer gets none of it. After a key that writes, its terminal holds the keys from the start.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { useState, type ReactNode } from 'react';
import { useKeys } from '../../src/ui/hooks';
import { usePrefix } from '../../src/ui/prefix';
import { SessionTerminal } from '../../src/views/terminal/session-terminal';
import { createFakeLink, type FakeLink } from '../support/fake-link';
import { APART_MS, pass, type Screen } from '../support/harness';
import { pressKey } from '../support/keys';
import { createHosts, renderInShell } from '../support/render-view';
import { wait } from './support/pick';

const shown = new Set<Screen>();
afterEach(async () => {
  for (const screen of shown) await screen.destroy();
  shown.clear();
});

const PROMPT = 'Do you want to proceed?';
const WORDS = /This session waits for an answer: what you type is not sent\. Press an arrow key or click here to answer\./;
const DOWN = '\u001b[B';

function fake(waits: boolean, asks: readonly unknown[] = []): FakeLink {
  const link: FakeLink = createFakeLink({
    'fit-terminal': { cols: 80, rows: 24 },
    'attach-terminal': (id: unknown) => {
      link.emit('terminal-reset', id, `${PROMPT} `, 0, null);
      return { seq: 0 };
    },
    'get-session-states': [{ sessionId: 's', attention: waits }],
    'get-confirmations': asks,
    'read-session-tail': { entries: [] },
    'terminal-input': true,
    'detach-terminal': true,
    'unfit-terminal': null,
    'set-viewing': true,
    'list-pending-diffs': [],
  });
  return link;
}

/** A view whose "t", as the chat's, "return", or "t" after the prefix opens the session's terminal. */
function Away(): ReactNode {
  const [there, setThere] = useState(false);
  const open = (): void => setThere(true);
  usePrefix('ctrl+]', !there, { run: open, alone: () => false });
  useKeys(!there, [
    { key: 't', label: 'terminal', run: open },
    { key: 'return', run: open },
  ]);
  return there ? <SessionTerminal sessionId="s" front focused onPress={() => {}} onResumed={() => {}} /> : <text>the chat</text>;
}

interface Chatted {
  readonly width?: number;
  readonly height?: number;
  /** Axiboard's own questions. */
  readonly asks?: readonly unknown[];
}

async function chat(waits: boolean, { width = 120, height = 24, asks = [] }: Chatted = {}) {
  const link = fake(waits, asks);
  const hosts = createHosts(link, 'sessions.chat', { sessionId: 's' });
  const screen = await renderInShell(<Away />, hosts, { width, height });
  shown.add(screen);
  /** Keys with no time between them. */
  const atOnce = async (...keys: string[]): Promise<void> => {
    for (const key of keys) {
      pass(100);
      await screen.run(() => pressKey(screen.setup.mockInput, key));
    }
  };
  const sent = () =>
    link
      .callsOf('terminal-input')
      .map(([, data]) => data)
      .filter((data) => data !== '\u001b[I' && data !== '\u001b[O');
  const words = async (): Promise<string> => (await screen.frame()).replaceAll(/\s+/g, ' ');
  const rows = (): unknown => link.callsOf('fit-terminal').at(-1)?.[2];
  return { ...screen, link, atOnce, sent, words, rows, notice: () => hosts.dialogs.notice.get(), dialogs: hosts.dialogs.dialogs };
}

test('"t" shuts the door of a session that waits from the start: nothing typed reaches it, however long the pause', async () => {
  const screen = await chat(true);
  await screen.press('t');
  // Said before anything is typed here.
  assert.match(await screen.words(), WORDS);
  // The end of "why not", and an Enter long after it.
  await screen.press('return', 'y', '1', 'backspace', 'return', 'shift+tab', 'return');
  await screen.paste('yes');
  await screen.press('return');
  assert.deepEqual(screen.sent(), []);
  assert.match(await screen.words(), WORDS);
  // An arrow is no part of a sentence: it opens the terminal, and does not move the choice on screen.
  await screen.press('down');
  assert.doesNotMatch(await screen.words(), WORDS);
  await screen.press('return');
  assert.deepEqual(screen.sent(), ['\r']);
  // The next one is the CLI's.
  await screen.press('down');
  assert.deepEqual(screen.sent(), ['\r', DOWN]);
});

test('keys that came in one piece, as on a slow line: a writing one among them shuts the door, an earlier one does not', async () => {
  const slow = await chat(true);
  // "t" and an Enter read at once: the chat takes both before the terminal is on screen.
  await slow.run(() => slow.setup.renderer.stdin.emit('data', Buffer.from('t\r')));
  assert.match(await slow.words(), WORDS);
  pass(APART_MS);
  await slow.press('return');
  assert.deepEqual(slow.sent(), []);
  // A letter on its own piece is over: the Enter that opens the terminal wrote nothing.
  const apart = await chat(true);
  await apart.press('z', 'return');
  assert.doesNotMatch(await apart.words(), WORDS);
  pass(APART_MS);
  await apart.atOnce('return');
  assert.deepEqual(apart.sent(), ['\r']);
});

test('after a key that writes nothing, or the prefix and its key, an Enter after a breath answers; one within it is dropped and said', async () => {
  for (const way of [['return'], ['ctrl+]', 't']]) {
    const screen = await chat(true);
    await screen.press(...way);
    assert.doesNotMatch(await screen.words(), WORDS);
    await screen.atOnce('return');
    // A hint, and no error: nothing failed.
    assert.deepEqual(screen.notice(), { text: 'Keys typed just after the change were not sent.', kind: 'hint' });
    pass(APART_MS);
    await screen.atOnce('return');
    assert.deepEqual(screen.sent(), ['\r'], way.join(' '));
  }
});

test('a session that waits for nothing, or only for a question of Axiboard, gets its keys at once', async () => {
  for (const [waits, asks] of [
    [false, []],
    [true, [{ id: 'c1', sessionId: 's' }]],
  ] as const) {
    const screen = await chat(waits, { asks });
    await screen.press('t');
    await screen.atOnce('l', 's', 'return');
    assert.deepEqual(screen.sent(), ['l', 's', '\r']);
    assert.equal(screen.notice(), null);
    assert.doesNotMatch(await screen.words(), WORDS);
  }
});

test('a click in the terminal, on the line or with the wheel opens the door', async () => {
  const acts: readonly ((screen: Awaited<ReturnType<typeof chat>>) => Promise<void>)[] = [(screen) => screen.click(PROMPT), (screen) => screen.click('This session waits'), (screen) => screen.run(() => screen.setup.mockMouse.scroll(5, 2, 'down'))];
  for (const act of acts) {
    const screen = await chat(true);
    await screen.press('t');
    assert.match(await screen.words(), WORDS);
    await act(screen);
    assert.doesNotMatch(await screen.words(), WORDS);
    await screen.atOnce('2');
    assert.deepEqual(screen.sent(), ['2']);
  }
});

test('the line takes rows of its own, so that it covers nothing, and goes once the session waits no more', async () => {
  for (const size of [
    { width: 80, height: 24 },
    { width: 60, height: 15 },
  ]) {
    const screen = await chat(true, size);
    await screen.press('t');
    const frame = await screen.words();
    assert.match(frame, WORDS);
    assert.match(frame, /Do you want to proceed\?/);
    const held = Number(screen.rows());
    screen.link.answer('get-session-states', [{ sessionId: 's' }]);
    await screen.run(() => wait(700));
    assert.doesNotMatch(await screen.words(), WORDS);
    assert.ok(Number(screen.rows()) > held);
    await screen.atOnce('l');
    assert.deepEqual(screen.sent(), ['l']);
  }
});

test('a terminal too small for a moment, or under a dialog that closes, keeps its door shut', async () => {
  const screen = await chat(true);
  await screen.press('t');
  await screen.press('return');
  await screen.resize(40, 7);
  assert.match(await screen.words(), /Too small: a terminal needs/);
  await screen.resize(120, 24);
  assert.match(await screen.words(), WORDS);
  await screen.press('return');
  assert.deepEqual(screen.sent(), []);
  const state: { answer?: Promise<boolean> } = {};
  await screen.run(() => {
    state.answer = screen.dialogs.confirm({ title: 'A question?', text: 'text' });
  });
  await screen.press('escape');
  assert.equal(await state.answer, false);
  pass(APART_MS);
  await screen.press('return');
  assert.deepEqual(screen.sent(), []);
  assert.match(await screen.words(), WORDS);
  // The user's arrow opens it, and the Enter after it answers.
  await screen.press('down', 'return');
  assert.deepEqual(screen.sent(), ['\r']);
});
