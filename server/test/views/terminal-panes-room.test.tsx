// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A split with no room for a terminal: nothing small is made, and what fits is offered.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { layoutsIn } from '../../src/ui/pane-layouts';
import { createShellStores } from '../../src/ui/shell-stores';
import { TARGET, view, destroyShown, show, split, type Panes } from './support/panes';

afterEach(destroyShown);

const asked = (screen: Panes): string | undefined => screen.hosts.dialogs.asked.get()[0]?.title;

test('a split with no room as asked starts nothing until the user takes what fits', async () => {
  // 39 columns: two panes side by side would have 19 each.
  const screen = await show({ width: 39 });
  await split(screen, 'split-right', 'Terminal');
  assert.equal(asked(screen), 'No room on the right for 20×5');
  await screen.press('escape');
  assert.equal(screen.link.callsOf('launch-session').length, 0);
  await split(screen, 'split-right', 'Terminal');
  assert.match(await screen.frame(), /Split down instead/);
  await screen.press('return');
  assert.equal(screen.link.callsOf('launch-session').length, 1);
  assert.match(await screen.frame(), /ready s1>[\s\S]*ready t1>/);
  assert.doesNotMatch(await screen.frame(), /Too small/);

  // The lower pane has 11 rows: no way fits, and only one pane at a time is left.
  await split(screen, 'split-down', 'Claude Code, configure');
  assert.equal(asked(screen), 'No room below for 20×5');
  await screen.press('escape');
  assert.equal(screen.place().viewId, view.id);
  screen.link.answer('launch-session', { sessionId: 't2' });
  await split(screen, 'split-down', 'Terminal');
  await screen.press('return');
  assert.match(await screen.frame(), /\(maximized, 3 panes\)/);
  assert.doesNotMatch(await screen.frame(), /Too small/);
});

test('an added session there is no room for is put where it fits, or nowhere', async () => {
  const screen = await show({ width: 39 });
  await split(screen, 'add-to-split', 'Map');
  assert.equal(asked(screen), 'No room on the right for 20×5');
  await screen.press('escape');
  assert.deepEqual(screen.offered(), ['split-right', 'split-down', 'add-to-split']);
  await split(screen, 'add-to-split', 'Map');
  await screen.press('return');
  assert.deepEqual([screen.columns('s2'), await screen.typedIn()], [39, 's2']);
  assert.match(await screen.frame(), /ready s1>[\s\S]*ready s2>/);
});

test('the form of a split there was no room for opens its session maximized', async () => {
  const stores = createShellStores(null);
  layoutsIn(stores.preferences).set('panes-made', { split: 'row', ratio: 0.5, a: { session: 's1' }, b: { session: 's2' } });
  const screen = await show({ stores, target: { ...TARGET, focusOn: { split: 'maximize' } } });
  assert.match(await screen.frame(), /\(maximized, 2 panes\)/);
  assert.equal(screen.place().target.focusOn, undefined);
});
