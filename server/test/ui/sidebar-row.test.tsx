// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a row of the side bar says where it is narrow: on its second line what is asked first, and beside its name the
// state first, whole.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SidebarRowText } from '../../src/ui/sidebar-row';
import type { SidebarRow } from '../../src/ui/sidebar-model';
import { createFakeLink } from '../support/fake-link';
import { createHosts, renderInShell } from '../support/render-view';

const row = (title: string, more?: string): SidebarRow => ({ key: title, title, more, indent: 0, target: {}, heading: true, below: true });

async function shown(line: SidebarRow, width: number): Promise<string> {
  const screen = await renderInShell(
    <box flexDirection="row" width={width} height={1}>
      <SidebarRowText row={line} selected={false} columns={width} />
    </box>,
    createHosts(createFakeLink(), 'x.y', {}),
    { width: 100, height: 4 },
  );
  const first = (await screen.frame()).split('\n')[0] ?? '';
  await screen.destroy();
  return first.trimEnd();
}

test('both are said where they fit, else what is asked, cut with an ellipsis when even that does not', async () => {
  const asks = row('asks for a permission', 'beta');
  assert.equal(await shown(asks, 40), 'asks for a permission · beta');
  assert.equal(await shown(asks, 24), 'asks for a permission');
  assert.equal(await shown(asks, 12), 'asks for a …');
  assert.equal(await shown(row('wants to run'), 40), 'wants to run');
});

const waiting: SidebarRow = { key: 's', title: 'w', indent: 2, mark: '◌', target: {}, detail: 'Awaiting a change to next.txt · 0m', whole: 'Awaiting', messages: '3 msgs', context: { text: '1k', tone: 'muted' } };

/** What is said after the name: the row is indented by two, then come the state's mark and a name of one letter. */
const facts = async (line: SidebarRow, columns: number): Promise<string> => (await shown(line, columns)).slice(5).trim();

test('a state is said whole at every width: what it waits for gives way first, then the age, then the marks', async () => {
  assert.equal(await facts(waiting, 90), '1k Awaiting a change to next.txt · 0m · 3 msgs');
  assert.equal(await facts(waiting, 50), '1k Awaiting a change… · 0m');
  assert.equal(await facts(waiting, 31), '1k Awaiting · 0m');
  assert.equal(await facts({ ...waiting, context: { text: '78%', tone: 'warning' } }, 31), '78% Awaiting');
  assert.equal(await facts(waiting, 20), 'Awaiting');
  const marked: SidebarRow = { ...waiting, flags: '◷', context: { text: '78%', tone: 'warning' } };
  assert.equal(await facts(marked, 31), '◷ 78% Awaiting');
  assert.equal(await facts(marked, 26), '78% Awaiting');
});

test('a state with no age, as a time alone, is cut at its end', async () => {
  const timed: SidebarRow = { ...waiting, context: undefined, messages: undefined, detail: 'Awaiting Jan 5, 09:00, 15:30' };
  assert.equal(await facts(timed, 31), 'Awaiting Jan 5,…');
});

test('what still runs in the background keeps its first words too', async () => {
  const background: SidebarRow = { ...waiting, context: undefined, messages: undefined, detail: '2 background tasks running · 1m', whole: '2 background' };
  assert.equal(await facts(background, 31), '2 background');
  assert.equal(await facts(background, 50), '2 background tasks r… · 1m');
  // The side bar at its narrowest: the words of the state take more than their share rather than be cut.
  assert.equal(await facts({ ...background, detail: 'Background task running · 1m', whole: 'Background' }, 19), 'Background');
});

test('a branch stands before the state where both have room, and alone where the row is narrow', async () => {
  const branched: SidebarRow = { ...waiting, context: undefined, messages: undefined, branch: 'feature/x' };
  assert.equal(await facts(branched, 60), '⎇ feature/x Awaiting a cha… · 0m');
  assert.equal(await facts(branched, 31), '⎇ feature/x');
  assert.equal(await facts({ ...branched, branch: 'a-branch-with-a-very-long-name' }, 44), 'Awaiting a change… · 0m');
});
