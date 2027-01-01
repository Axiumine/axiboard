// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A view opened with an order by a button, left and come back to: the order is done once.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import type { ViewProps, ViewTarget } from '../../src/ui/contract';
import { ChangesView } from '../../src/views/git/changes-view';
import { WorktreesView } from '../../src/views/worktrees/list-view';
import { Away } from '../support/away';
import { createFakeLink, type Answers } from '../support/fake-link';
import { createHosts, renderInShell, type Rendered } from '../support/render-view';
import { repository } from './git-fixtures';
import { answers } from './worktrees-fixtures';

interface Order {
  readonly View: (props: ViewProps) => ReturnType<typeof ChangesView>;
  readonly target: ViewTarget;
  readonly replies: Answers;
}

async function ordered(t: TestContext, { View, target, replies }: Order): Promise<{ screen: Rendered; see: () => Promise<string> }> {
  const screen = await renderInShell(
    <Away>
      <View target={target} focused />
    </Away>,
    createHosts(createFakeLink(replies), 'git.changes', target),
    { width: 120, height: 44 },
  );
  t.after(screen.destroy);
  const see = async (): Promise<string> => {
    await screen.run(() => sleep(30));
    return screen.frame();
  };
  return { screen, see };
}

test('the commit a button asks for opens once', async (t) => {
  const { screen, see } = await ordered(t, {
    View: ChangesView,
    target: { projectId: 'order-commit', focusOn: { commit: '1' } },
    replies: { 'get-project-vcs': { ok: true, git: true, hg: false }, 'get-project-git-info': { repositories: [repository()] }, 'get-project-git-diff': { ok: true, diff: '', diffId: 'd'.repeat(40) } },
  });
  assert.match(await see(), /1 staged file on main/);
  await screen.press('escape', 'ctrl+l', 'ctrl+l');
  const back = await see();
  assert.match(back, /new\.txt/);
  assert.doesNotMatch(back, /staged file on/);
});

test('Remove merged, asked for by a button, opens once', async (t) => {
  const { screen, see } = await ordered(t, { View: WorktreesView, target: { projectId: 'order-merged', focusOn: { merged: '1' } }, replies: answers() });
  assert.match(await see(), /Remove merged worktrees in app/);
  await screen.press('escape', 'ctrl+l', 'ctrl+l');
  const back = await see();
  assert.match(back, /1 repository/);
  assert.doesNotMatch(back, /Remove merged worktrees/);
});
