// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A key of a view brings the keyboard into a session's terminal: what is written there was typed for the view, and a
// session that waits for an answer gets none of it.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { useState, type ReactNode } from 'react';
import { useKeys } from '../../src/ui/hooks';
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
const WORDS = /This session waits for an answer, and what you typed was not sent\. Press an arrow key or click here to answer\./;
const DOWN = '\u001b[B';

function fake(waits: boolean): FakeLink {
  const link: FakeLink = createFakeLink({
    'fit-terminal': { cols: 80, rows: 24 },
    'attach-terminal': (id: unknown) => {
      link.emit('terminal-reset', id, `${PROMPT} `, 0, null);
      return { seq: 0 };
    },
    'get-session-states': [{ sessionId: 's', attention: waits }],
    'terminal-input': true,
    'detach-terminal': true,
    'unfit-terminal': null,
    'set-viewing': true,
    'list-pending-diffs': [],
  });
  return link;
}

/** A view whose "t" opens the session's terminal, as the chat's does. */
function Away(): ReactNode {
  const [there, setThere] = useState(false);
  useKeys(!there, [{ key: 't', label: 'terminal', run: () => setThere(true) }]);
  return there ? <SessionTerminal sessionId="s" front focused onPress={() => {}} onResumed={() => {}} /> : <text>the chat</text>;
}

async function chat(waits: boolean, { width = 120, height = 24 } = {}) {
  const link = fake(waits);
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
  return { ...screen, link, atOnce, sent, words, rows, notice: () => hosts.dialogs.notice.get()?.text ?? '' };
}

test('"t" and the rest of a sentence reach nothing of a session that waits, however long the pause before its Enter', async () => {
  const screen = await chat(true);
  await screen.press('t');
  await screen.atOnce('r', 'y');
  await screen.press('return', 'y', '1');
  await screen.paste('yes');
  assert.deepEqual(screen.sent(), []);
  assert.match(await screen.words(), WORDS);
  // An arrow is no part of a sentence.
  await screen.press('down');
  await screen.press('return');
  assert.deepEqual(screen.sent(), [DOWN, '\r']);
  assert.doesNotMatch(await screen.words(), WORDS);
});

test('with nothing written, an Enter after a breath answers; one within it is dropped and said', async () => {
  const screen = await chat(true);
  await screen.press('t');
  await screen.atOnce('return');
  assert.match(screen.notice(), /Keys typed just after the change were not sent/);
  pass(APART_MS);
  await screen.atOnce('return');
  assert.deepEqual(screen.sent(), ['\r']);
});

test('a session that waits for nothing gets its keys at once', async () => {
  const screen = await chat(false);
  await screen.press('t');
  await screen.atOnce('l', 's', 'return');
  assert.deepEqual(screen.sent(), ['l', 's', '\r']);
  assert.equal(screen.notice(), '');
  assert.doesNotMatch(await screen.words(), WORDS);
});

test('a click in the terminal, on the line or with the wheel opens the door', async () => {
  const acts: readonly ((screen: Awaited<ReturnType<typeof chat>>) => Promise<void>)[] = [(screen) => screen.click(PROMPT), (screen) => screen.click('This session waits'), (screen) => screen.run(() => screen.setup.mockMouse.scroll(5, 2, 'down'))];
  for (const act of acts) {
    const screen = await chat(true);
    await screen.press('t');
    await screen.atOnce('h');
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
    const before = screen.rows();
    await screen.atOnce('h');
    const frame = await screen.words();
    assert.match(frame, WORDS);
    assert.match(frame, /Do you want to proceed\?/);
    assert.ok(Number(screen.rows()) < Number(before));
    screen.link.answer('get-session-states', [{ sessionId: 's' }]);
    await screen.run(() => wait(700));
    assert.doesNotMatch(await screen.words(), WORDS);
    await screen.atOnce('l');
    assert.deepEqual(screen.sent(), ['l']);
  }
});
