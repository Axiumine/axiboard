// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Impact" of History and Worktrees: Node Knowledge opens on its Impact tab and analyses at once.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { show, status, tools } from './screen';

const asked = (focusOn: Record<string, string>) => show('knowledge.graph', { projectId: 'p1', focusOn }, { 'get-knowledge-status': status(), 'knowledge-query': tools({ detect_changes: {} }) });

test('what came since a commit is asked at once, once', async () => {
  const screen = await asked({ tab: 'impact', against: 'since', ref: 'abc1234' });
  const frame = await screen.frame();
  assert.match(frame, /Compare with: Since a commit or tag/);
  assert.match(frame, /abc1234/);
  assert.equal(screen.link.callsOf('knowledge-query').length, 1);
  assert.match(JSON.stringify(screen.link.callsOf('knowledge-query')[0]), /abc1234/);
  await screen.destroy();
});

test('the branch against its base, with no ref', async () => {
  const screen = await asked({ tab: 'impact', against: 'branch' });
  assert.match(await screen.frame(), /Compare with: This branch against its base/);
  assert.equal(screen.link.callsOf('knowledge-query').length, 1);
  await screen.destroy();
});

test('a tab opened by hand analyses nothing', async () => {
  const screen = await asked({ tab: 'impact' });
  assert.match(await screen.frame(), /Compare with: Uncommitted/);
  assert.equal(screen.link.callsOf('knowledge-query').length, 0);
  await screen.destroy();
});
