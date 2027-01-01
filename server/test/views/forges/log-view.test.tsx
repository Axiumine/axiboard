// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The log on screen: its keys and its mouse, the search, the folds and following the end.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { useEffect, useState, type ReactNode } from 'react';
import { actionsRows, gitlabRows, type LogRow } from '../../../src/views/forges/log-model';
import { LogView, useFolds } from '../../../src/views/forges/log-view';
import { createFakeLink } from '../../support/fake-link';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';

const ESC = '\u001b';

function View({ rows, going, focused = true }: Readonly<{ rows: readonly LogRow[]; going?: boolean; focused?: boolean }>): ReactNode {
  const folding = useFolds();
  return <LogView rows={rows} folding={folding} focused={focused} going={going} empty="Nothing said" />;
}

async function show(t: TestContext, node: ReactNode, size = { width: 80, height: 24 }): Promise<Rendered> {
  const screen = await renderInShell(node, createHosts(createFakeLink(), 'github.actions', {}), size);
  t.after(screen.destroy);
  return screen;
}

const LOG = '2026-01-02T10:00:00Z ##[group]Install\nnpm ci\n##[endgroup]\nfirst needle\nplain\nsecond needle';
const rows = actionsRows(LOG, { prefix: 'w', under: [] });

const on = async (screen: Rendered): Promise<string> => (await screen.frame()).split('\n').find((line) => line.startsWith('›')) ?? '';

test('a group folds and unfolds by the keys and the mouse', async (t) => {
  const screen = await show(t, <View rows={rows} />);
  assert.doesNotMatch(await screen.frame(), /npm ci/);
  await screen.press('return');
  assert.match(await screen.frame(), /▾ Install/);
  assert.match(await screen.frame(), /npm ci/);
  await screen.press('space');
  assert.doesNotMatch(await screen.frame(), /npm ci/);
  await screen.click('Install');
  assert.match(await screen.frame(), /npm ci/);
  await screen.press('c');
  assert.doesNotMatch(await screen.frame(), /npm ci/);
  await screen.press('e');
  assert.match(await screen.frame(), /npm ci/);
  // A line folds nothing.
  await screen.press('down', 'return');
  assert.match(await screen.frame(), /npm ci/);
});

test('t shows the time of each line, and the wheel moves', async (t) => {
  const screen = await show(t, <View rows={rows} />);
  await screen.press('t');
  assert.match(await screen.frame(), /10:00:00/);
  await screen.press('t');
  assert.doesNotMatch(await screen.frame(), /10:00:00/);
  await screen.run(() => screen.setup.mockMouse.scroll(5, 2, 'down'));
  assert.match(await on(screen), /second needle/);
  await screen.run(() => screen.setup.mockMouse.scroll(5, 2, 'up'));
  assert.match(await on(screen), /Install/);
  // A wheel that goes sideways does not move.
  await screen.run(() => screen.setup.mockMouse.scroll(5, 2, 'left'));
  assert.match(await on(screen), /Install/);
});

test('from the end, a search goes round to the first hit', async (t) => {
  const screen = await show(t, <View rows={rows} />);
  await screen.press('end', '/');
  await screen.type('first');
  assert.match(await on(screen), /first needle/);
});

test('a search finds, goes to each hit round, and unfolds the group that holds one', async (t) => {
  const screen = await show(t, <View rows={rows} />);
  await screen.press('/');
  await screen.type('needle');
  assert.match(await screen.frame(), /1 of 2 · enter for the next/);
  assert.match(await on(screen), /first needle/);
  await screen.press('return');
  assert.match(await on(screen), /second needle/);
  await screen.press('down');
  assert.match(await on(screen), /first needle/);
  await screen.press('up');
  assert.match(await on(screen), /second needle/);
  await screen.press('escape', '/');
  await screen.type('npm');
  assert.match(await screen.frame(), /1 of 1/);
  assert.match(await on(screen), /npm ci/);
  await screen.press('escape');
  assert.doesNotMatch(await screen.frame(), /npm ci|of 1/);
});

test('a search that finds nothing says so, and enter goes nowhere', async (t) => {
  const screen = await show(t, <View rows={rows} />);
  await screen.press('ctrl+f');
  assert.match(await screen.frame(), /Search/);
  await screen.type('zzz');
  await screen.press('return', 'up');
  assert.match(await screen.frame(), /No results/);
  assert.match(await on(screen), /Install/);
});

test('a hit that a fold takes away is no longer counted, and enter goes to the first one left', async (t) => {
  const step: LogRow = { id: 's', text: 'Step', under: [], fold: { folded: false, sealed: true } };
  const held: LogRow[] = [step, { id: 'in', text: 'needle inside', under: ['s'] }, { id: 'out', text: 'needle outside', under: [] }];
  const screen = await show(t, <View rows={held} />);
  await screen.press('/');
  await screen.type('needle');
  await screen.click('Step');
  assert.match(await screen.frame(), /0 of 1/);
  await screen.press('return');
  assert.match(await screen.frame(), /1 of 1/);
  assert.match(await on(screen), /needle outside/);
});

test('left and right go sideways along long lines', async (t) => {
  const long = actionsRows(`start${'.'.repeat(100)}finish`, { prefix: 'w', under: [] });
  const screen = await show(t, <View rows={long} />, { width: 60, height: 10 });
  assert.match(await screen.frame(), /start/);
  for (let step = 0; step < 8; step += 1) await screen.press('right');
  const moved = await screen.frame();
  assert.match(moved, /finish/);
  assert.doesNotMatch(moved, /start/);
  for (let step = 0; step < 9; step += 1) await screen.press('left');
  assert.match(await screen.frame(), /start/);
});

test('the colours of a log are drawn from its codes, and nothing else of them is shown', async (t) => {
  const coloured = gitlabRows(`${ESC}[31;1mred${ESC}[0m ${ESC}[38;2;1;2;3;48;5;4;3;4;2mtrue${ESC}[0m ${ESC}]0;title\u0007end`);
  const screen = await show(t, <View rows={coloured} focused={false} />);
  const frame = await screen.frame();
  assert.match(frame, /red true end/);
  assert.doesNotMatch(frame, /title|\[31/);
});

test('with no line the log says why there is none', async (t) => {
  const screen = await show(t, <View rows={[]} />);
  assert.match(await screen.frame(), /Nothing said/);
  await screen.press('return', '/');
  await screen.type('a');
  assert.match(await screen.frame(), /No results/);
  await screen.press('escape');
  assert.doesNotMatch(await screen.frame(), /No results/);
});

test('a log of 100,000 lines shows its last one while it follows', async (t) => {
  const many = gitlabRows(Array.from({ length: 100_000 }, (_, at) => `line ${at + 1}`).join('\n'));
  const screen = await show(t, <View rows={many} going />);
  const frame = await screen.frame();
  assert.match(frame, /Following the end/);
  assert.match(frame, /line 100000/);
  await screen.press('home');
  assert.match(await screen.frame(), /line 1\b/);
});

test('the last row of a log that does not grow is unfolded where it is', async (t) => {
  const head: LogRow = { id: 'h', text: 'Step', under: [], fold: { folded: true } };
  const screen = await show(t, <View rows={[{ id: 'a', text: 'First', under: [] }, head, { id: 'b', text: 'inside', under: ['h'] }]} />);
  await screen.press('end', 'return');
  assert.match(await on(screen), /Step/);
  assert.doesNotMatch(await screen.frame(), /Following/);
});

interface GrowingProps {
  readonly hold: (grow: (going: boolean, count: number) => void) => void;
  readonly start?: { going: boolean; count: number };
}

function Growing({ hold, start = { going: true, count: 2 } }: Readonly<GrowingProps>): ReactNode {
  const [state, setState] = useState(start);
  useEffect(() => {
    hold((going, count) => setState({ going, count }));
  });
  const grown = Array.from({ length: state.count }, (_, at) => ({ id: String(at), text: `line ${at}`, under: [] }));
  return <View rows={grown} going={state.going} />;
}

test('what comes as a followed log ends is followed too', async (t) => {
  const held: { grow?: (going: boolean, count: number) => void } = {};
  const screen = await show(
    t,
    <Growing
      hold={(grow) => {
        held.grow = grow;
      }}
    />,
  );
  assert.match(await on(screen), /line 1/);
  await screen.run(() => held.grow?.(false, 2));
  await screen.run(() => held.grow?.(false, 4));
  assert.match(await on(screen), /line 3/);
});

test('a log that starts to grow while it is on screen is followed', async (t) => {
  const held: { grow?: (going: boolean, count: number) => void } = {};
  const screen = await show(
    t,
    <Growing
      start={{ going: false, count: 0 }}
      hold={(grow) => {
        held.grow = grow;
      }}
    />,
  );
  await screen.run(() => held.grow?.(true, 3));
  assert.match(await screen.frame(), /Following the end/);
  assert.match(await on(screen), /line 2/);
});

test('closing a search leaves the cursor on the fold that hid its hit', async (t) => {
  const group = actionsRows('above\n##[group]Install\nnpm ci\n##[endgroup]\nbelow\nlast', { prefix: 'w', under: [] });
  const screen = await show(t, <View rows={group} />);
  await screen.press('/');
  await screen.type('npm');
  assert.match(await on(screen), /npm ci/);
  await screen.press('escape');
  assert.match(await on(screen), /▸ Install/);
});
