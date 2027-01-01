// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The references that no longer hold: how many, which, and the jump to the agent's section.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { References } from '../../../src/views/activity/references';
import { createFakeLink } from '../../support/fake-link';
import { createHosts, renderInShell } from '../../support/render-view';
import { answer, notice, titleOfDialog } from '../screen';

const FOUND = [
  { where: 'CLAUDE.md', profileId: null, tab: null, text: 'scripts/old.sh' },
  { where: 'Reviewer, memory', profileId: 'a1', tab: 'memory', text: 'src/gone.ts' },
];

async function view(answered: unknown) {
  const link = createFakeLink({ 'get-invalid-references': answered });
  const screen = await renderInShell(<References projectId="p1" focused />, createHosts(link, 'activity.main', { projectId: 'p1' }), { width: 100, height: 20 });
  return { link, screen };
}

test('it says how many, and one of an agent opens its section', async () => {
  const { screen } = await view(FOUND);
  assert.match(await screen.frame(), /2 references no longer valid: press f/);
  await screen.press('f');
  assert.match(titleOfDialog(screen) ?? '', /^2 references no longer valid\. Cited in/);
  await answer(screen, null);
  assert.equal(screen.place().viewId, 'activity.main');
  await screen.press('f');
  const [asked] = screen.hosts.dialogs.asked.get();
  // The file that cites it is there: nothing says it is not.
  assert.doesNotMatch(await screen.frame(), /unavailable/);
  assert.deepEqual(asked?.kind === 'pick' ? asked.choices.map((choice) => choice.disabled) : [], [undefined, undefined]);
  await answer(screen, '0');
  assert.equal(screen.place().viewId, 'activity.main');
  assert.equal(notice(screen), 'CLAUDE.md cites it: change it there.');
  await screen.press('f');
  await answer(screen, '1');
  assert.deepEqual(screen.place(), { viewId: 'agents.page', target: { focusOn: { id: 'a1', tab: 'memory' } } });
  await screen.destroy();
});

test('it says nothing with none, or where it cannot be read', async () => {
  for (const answered of [[], { error: 'No project.' }]) {
    const { screen } = await view(answered);
    assert.doesNotMatch(await screen.frame(), /no longer valid/);
    await screen.press('f');
    assert.equal(titleOfDialog(screen), undefined);
    await screen.destroy();
  }
});
