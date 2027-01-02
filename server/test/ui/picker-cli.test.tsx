// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A pick dialog that chooses a CLI says, on its choice, that a session of it would not start.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Choice } from '../../src/ui/contract';
import { Picker } from '../../src/ui/picker';
import { createFakeLink, type FakeLink } from '../support/fake-link';
import { createHosts, renderInShell } from '../support/render-view';

const CHECK = {
  'check-installation-part': (id: unknown) => ({ id, label: String(id), state: id === 'claude' ? 'ok' : 'fix', text: 'Not found.' }),
};

// Wide enough for the whole of a choice: the dialog takes part of the screen, and cuts what does not fit.
const draw = (link: FakeLink, choices: readonly Choice[]) => renderInShell(<Picker title="CLI" choicesFor={() => choices} answer={() => undefined} />, createHosts(link, 'x.y', {}), { width: 120, height: 20 });

test('a CLI that cannot start says so on its choice, beside what the choice says already', async () => {
  const link = createFakeLink(CHECK);
  const choices = [
    { id: '', title: 'Ask each time' },
    { id: 'claude', title: 'Claude', detail: 'a new session here' },
    { id: 'codex', title: 'Codex', detail: 'a new session here' },
    { id: 'opencode', title: 'OpenCode', disabled: true },
    { id: 'terminal', title: 'Terminal' },
  ];
  const screen = await draw(link, choices);
  const frame = await screen.frame();
  assert.match(frame, /Codex +not installed or not working · a new session here/);
  assert.match(frame, /OpenCode +not installed or not working · \(unavailable\)/);
  assert.doesNotMatch(frame, /(Claude|Terminal|Ask each time) +not installed/);
  assert.deepEqual(link.callsOf('check-installation-part'), [['claude'], ['codex'], ['opencode']]);
  await screen.destroy();
});

test('on a narrow screen the words of a CLI that cannot start stay whole, and what its choice says goes', async () => {
  const choices = [
    { id: 'claude', title: 'Claude', detail: 'a new session here' },
    { id: 'codex', title: 'Codex', detail: 'a new session here' },
    { id: 'opencode', title: 'OpenCode', detail: 'a new session here' },
  ];
  for (const width of [100, 80, 50]) {
    const screen = await renderInShell(<Picker title="CLI" choicesFor={() => choices} answer={() => undefined} />, createHosts(createFakeLink(CHECK), 'x.y', {}), { width, height: 20 });
    const frame = await screen.frame();
    assert.match(frame, /Codex +not installed or not working +│/, `${width}`);
    assert.match(frame, /OpenCode +not installed or not working +│/, `${width}`);
    await screen.destroy();
  }
});

test('a pick of anything else asks nothing of the installation, nor does a computer that cannot check itself', async () => {
  const link = createFakeLink(CHECK);
  const other = await draw(link, [
    { id: 'codex', title: 'Codex' },
    { id: 'all', title: 'All CLIs' },
  ]);
  assert.doesNotMatch(await other.frame(), /not installed/);
  await other.destroy();
  const old = createFakeLink(CHECK, { missing: ['check-installation-part'] });
  const screen = await draw(old, [{ id: 'codex', title: 'Codex' }]);
  assert.doesNotMatch(await screen.frame(), /not installed/);
  await screen.destroy();
  assert.deepEqual([link.callsOf('check-installation-part'), old.callsOf('check-installation-part')], [[], []]);
});

test('what the chosen row says and has no room for stands whole under the list', async () => {
  const said = 'New sessions of the project stop working in it. Nothing on disk changes.';
  const choices = [
    { id: 'detach', title: 'Detach', detail: said },
    { id: 'files', title: 'Show in Files', detail: 'Here' },
  ];
  const screen = await renderInShell(<Picker title="lib" choicesFor={(query) => (query ? [] : choices)} answer={() => undefined} />, createHosts(createFakeLink(CHECK), 'x.y', {}), { width: 80, height: 24 });
  const words = (frame: string): string => frame.replaceAll(/[│\s]+/g, ' ');
  assert.ok(words(await screen.frame()).includes(said), await screen.frame());
  await screen.press('down');
  assert.ok(!words(await screen.frame()).includes(said), await screen.frame());
  // With no choice left there is nothing to say.
  await screen.type('zzz');
  assert.match(await screen.frame(), /Nothing matches/);
  await screen.destroy();
});
