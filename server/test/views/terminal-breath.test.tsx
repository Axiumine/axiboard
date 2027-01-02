// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A key of a view brings the keyboard into a session's terminal: what is typed in the same breath was typed for the view.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { useState, type ReactNode } from 'react';
import { useKeys } from '../../src/ui/hooks';
import { SessionTerminal } from '../../src/views/terminal/session-terminal';
import { createFakeLink, type FakeLink } from '../support/fake-link';
import { pass, type Screen } from '../support/harness';
import { pressKey } from '../support/keys';
import { createHosts, renderInShell } from '../support/render-view';

const shown = new Set<Screen>();
afterEach(async () => {
  for (const screen of shown) await screen.destroy();
  shown.clear();
});

function fake(waits: boolean): FakeLink {
  const link: FakeLink = createFakeLink({
    'fit-terminal': { cols: 80, rows: 24 },
    'attach-terminal': (id: unknown) => {
      link.emit('terminal-reset', id, 'Do you want to proceed? ', 0, null);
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

async function chat(waits: boolean) {
  const link = fake(waits);
  const hosts = createHosts(link, 'sessions.chat', { sessionId: 's' });
  const screen = await renderInShell(<Away />, hosts, { width: 120, height: 24 });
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
  return { ...screen, atOnce, sent, notice: () => hosts.dialogs.notice.get()?.text ?? '' };
}

test('"t" and the rest of a word with its Enter reach nothing of a session that waits, nor does a paste', async () => {
  const screen = await chat(true);
  await screen.press('t');
  await screen.atOnce('r', 'y', 'return');
  assert.match(screen.notice(), /Keys typed just after the change were not sent/);
  pass(100);
  await screen.paste('yes');
  assert.deepEqual(screen.sent(), []);
  // After a pause the user answers in the terminal as ever.
  await screen.press('1');
  await screen.atOnce('return');
  assert.deepEqual(screen.sent(), ['1', '\r']);
});

test('a session that waits for nothing gets its keys at once', async () => {
  const screen = await chat(false);
  await screen.press('t');
  await screen.atOnce('l', 's', 'return');
  assert.deepEqual(screen.sent(), ['l', 's', '\r']);
  assert.equal(screen.notice(), '');
});

test('a click in the terminal is on purpose: what is typed after it goes', async () => {
  const screen = await chat(true);
  await screen.press('t');
  await screen.click('Do you want to proceed?');
  await screen.atOnce('2');
  assert.deepEqual(screen.sent(), ['2']);
});
