// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Labels as chips (src/ui/chips.tsx), and in a row of a list (src/ui/list.tsx).
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { ReactNode } from 'react';
import { LabelChips } from '../../src/ui/chips';
import { List } from '../../src/ui/kit';
import { createFakeLink } from '../support/fake-link';
import { draw, type Screen } from '../support/harness';
import { createHosts, renderInShell } from '../support/render-view';

const LABELS = [
  { name: 'bug', color: 'ff0000' },
  { name: 'ui\u001b[31m', color: '#00ff00' },
  { name: 'odd', color: 'rebeccapurple' },
  { name: 'none', color: '' },
];

async function drawn(t: TestContext, node: ReactNode): Promise<Screen> {
  const screen = await draw(<box flexDirection="row">{node}</box>, { width: 80, height: 4 });
  t.after(() => screen.destroy());
  return screen;
}

test('a row shows three labels by their names, and how many more there are', async (t) => {
  const screen = await drawn(t, <LabelChips labels={LABELS} />);
  assert.match(await screen.frame(), /● bug ● ui ● odd \+1/);
});

test('a page shows them all', async (t) => {
  const screen = await drawn(t, <LabelChips labels={LABELS} all />);
  const frame = await screen.frame();
  assert.match(frame, /● bug ● ui ● odd ● none/);
  assert.doesNotMatch(frame, /\+\d/);
});

test('on a page the ones that do not fit go to the next line, each whole', async (t) => {
  const many = Array.from({ length: 12 }, (_, at) => ({ name: `team::number-${at}`, color: 'ff0000' }));
  const screen = await draw(<LabelChips labels={many} all />, { width: 40, height: 14 });
  t.after(() => screen.destroy());
  const frame = await screen.frame();
  for (const label of many) assert.ok(frame.includes(`● ${label.name}`), label.name);
});

test('the labels of a row leave the title its room on a narrow screen', async (t) => {
  const long = ['area::somewhere-far', 'priority::very-high', 'workflow::in-review'].map((name) => ({ name, color: '' }));
  const row = { title: '#1 The title of the row that stays readable', detail: 'open · ann · 3 comments · assigned to bob', labels: long };
  const list = <List items={[row]} keyOf={(one) => one.title} row={(one) => one} focused />;
  const screen = await renderInShell(list, createHosts(createFakeLink(), 'probe', {}), { width: 80, height: 24 });
  t.after(() => screen.destroy());
  assert.match(await screen.frame(), /#1 The title of the row that stays readable/);
});

test('the state of a row is never cut: the labels, the detail and then the title give way', async (t) => {
  const long = [{ name: 'area::somewhere-far', color: '' }];
  const rows = [
    { title: '!4 Short', detail: 'ann · feature-of-a-long-name → main · 3d ago', labels: long, state: 'pipeline failed · Conflicts' },
    { title: '!5 A title so long that it takes the whole of a narrow row by itself and more', state: 'Conflicts' },
  ];
  const list = <List items={rows} keyOf={(one) => one.title} row={(one) => one} focused filterable />;
  const screen = await renderInShell(list, createHosts(createFakeLink(), 'probe', {}), { width: 60, height: 12 });
  t.after(() => screen.destroy());
  const frame = await screen.frame();
  assert.match(frame, /!4 Short.* · pipeline failed · Conflicts/);
  assert.match(frame, /!5 A title so long.* Conflicts/);
  // The filter reads the state too.
  await screen.press('/');
  await screen.type('pipeline');
  const filtered = await screen.frame();
  assert.match(filtered, /!4 Short/);
  assert.doesNotMatch(filtered, /!5 A title/);
});
