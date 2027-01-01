// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The cursor when rows come and go by themselves, headings it passes over, and a filter left with Enter.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { useState, type ReactNode } from 'react';
import { useKeys } from '../../src/ui/hooks';
import { List, type ListRow } from '../../src/ui/list';
import { createFakeLink } from '../support/fake-link';
import { pass } from '../support/harness';
import { pressKey } from '../support/keys';
import { createHosts, renderInShell, type Rendered } from '../support/render-view';

interface Row {
  readonly id: string;
  readonly name: string;
  readonly button?: true;
  readonly heading?: true;
  readonly means?: string;
}

const row = (id: string, rest: Partial<Row> = {}): Row => ({ id, name: id, ...rest });
const drawn = (item: Row): ListRow => ({ title: item.name });
/** The title of the row under the cursor: the list is at the left edge. */
const chosen = (frame: string): string =>
  frame
    .split('\n')
    .find((line) => line.startsWith('› '))
    ?.slice(2)
    .trim() ?? '';

interface Asked {
  readonly kindOf?: (item: Row) => string;
  readonly selected?: string;
  readonly of?: string;
}

/** A list whose rows and what is asked of it the test changes, as the engine and the view would. */
async function show(context: TestContext, initial: readonly Row[], first: Asked = {}, height = 10) {
  const opened: string[] = [];
  const state: { rows?: (rows: readonly Row[]) => void; asked?: (asked: Asked) => void } = {};
  function Probe(): ReactNode {
    const [rows, setRows] = useState(initial);
    const [asked, setAsked] = useState(first);
    state.rows = setRows;
    state.asked = setAsked;
    return <List items={rows} keyOf={(item) => item.id} row={drawn} focused skips={(item) => !!item.heading} meansOf={(item) => item.means ?? ''} onOpen={(item) => opened.push(item.id)} {...asked} />;
  }
  const screen = await renderInShell(<Probe />, createHosts(createFakeLink(), 'x.y', {}), { width: 40, height });
  context.after(() => screen.destroy());
  return {
    ...screen,
    opened,
    rows: (rows: readonly Row[]) => screen.run(() => state.rows?.(rows)),
    asked: (asked: Asked) => screen.run(() => state.asked?.(asked)),
    both: (asked: Asked, rows: readonly Row[]) =>
      screen.run(() => {
        state.asked?.(asked);
        state.rows?.(rows);
      }),
    on: async () => chosen(await screen.frame()),
    /** Enter with no time gone by since what was last done. */
    enterNow: () => screen.run(() => pressKey(screen.setup.mockInput, 'return')),
  };
}

const ownKind = (item: Row): string => item.id;
const buttonKind = (item: Row): string => (item.button ? 'button' : item.id);

test('a command that goes takes the cursor to no other, and back on it enter waits a moment', async (context) => {
  const screen = await show(context, [row('stop'), row('quit and stop all')], { kindOf: ownKind });
  assert.equal(await screen.on(), 'stop');
  await screen.rows([row('quit and stop all')]);
  assert.equal(await screen.on(), '');
  await screen.press('return');
  assert.deepEqual(screen.opened, []);
  await screen.rows([row('stop'), row('quit and stop all')]);
  assert.equal(await screen.on(), 'stop');
  await screen.enterNow();
  assert.deepEqual(screen.opened, []);
  await screen.press('return');
  assert.deepEqual(screen.opened, ['stop']);
});

test('from no row the arrows go on from the place it had, and what the user chose opens at once', async (context) => {
  const screen = await show(context, [row('a'), row('b'), row('c')], { kindOf: ownKind });
  await screen.press('down');
  await screen.rows([row('a'), row('c')]);
  assert.equal(await screen.on(), '');
  await screen.press('down');
  assert.equal(await screen.on(), 'c');
  await screen.enterNow();
  assert.deepEqual(screen.opened, ['c']);
  await screen.rows([row('a'), row('b')]);
  assert.equal(await screen.on(), '');
  await screen.press('up');
  assert.equal(await screen.on(), 'a');
  // A wheel turned sideways moves nothing, on a row or on none.
  await screen.rows([row('b')]);
  await screen.run(() => screen.setup.mockMouse.scroll(5, 0, 'left'));
  assert.equal(await screen.on(), '');
});

test('a row of a kind makes way for the nearest of its kind, and enter waits for it', async (context) => {
  const version = row('version');
  const source = row('source code');
  const screen = await show(context, [version, row('check', { button: true }), source], { kindOf: buttonKind });
  await screen.press('down');
  await screen.rows([version, source]);
  assert.equal(await screen.on(), '');
  await screen.rows([version, row('download', { button: true }), row('notes'), source]);
  assert.equal(await screen.on(), 'download');
  await screen.enterNow();
  assert.deepEqual(screen.opened, []);
  await screen.press('return');
  assert.deepEqual(screen.opened, ['download']);
});

test('enter waits too when the row under the cursor comes to act on something else', async (context) => {
  const screen = await show(context, [row('stop', { means: 'one session' })], { kindOf: ownKind });
  await screen.rows([row('stop', { means: 'another session' })]);
  await screen.enterNow();
  assert.deepEqual(screen.opened, []);
  pass(1000);
  await screen.enterNow();
  assert.deepEqual(screen.opened, ['stop']);
});

test('what the view asks for is no slide, and other rows keep the place', async (context) => {
  const screen = await show(context, [row('a'), row('b')], { kindOf: ownKind, selected: 'a', of: 'first' });
  await screen.asked({ kindOf: ownKind, selected: 'b', of: 'first' });
  await screen.enterNow();
  assert.deepEqual(screen.opened, ['b']);
  // Other rows, as another tab's, that come with what asks for them: the same place, and no wait.
  await screen.both({ kindOf: ownKind, of: 'second' }, [row('c'), row('d')]);
  assert.equal(await screen.on(), 'd');
  await screen.enterNow();
  assert.deepEqual(screen.opened, ['b', 'd']);
});

test('a list with no kinds keeps its place, and its enter never waits', async (context) => {
  const screen = await show(context, [row('a'), row('b'), row('c')]);
  await screen.press('down');
  await screen.rows([row('a'), row('c')]);
  assert.equal(await screen.on(), 'c');
  await screen.enterNow();
  assert.deepEqual(screen.opened, ['c']);
});

const head = (id: string): Row => row(id, { heading: true });

test('the cursor passes over headings, and those over and under it stay in sight', async (context) => {
  const items = [head('first'), ...['a', 'b', 'c', 'd', 'e'].map((id) => row(id)), head('the end'), head('no more')];
  const screen = await show(context, items, {}, 4);
  assert.equal(await screen.on(), 'a');
  assert.match(await screen.frame(), /first/);
  await screen.press('end');
  assert.equal(await screen.on(), 'e');
  assert.match(await screen.frame(), /the end[\s\S]*no more/);
  await screen.press('home');
  assert.equal(await screen.on(), 'a');
  assert.match(await screen.frame(), /first/);
});

test('with headings alone it is on none, and the list still scrolls', async (context) => {
  const screen = await show(context, ['one', 'two', 'three', 'four', 'five', 'six'].map(head), {}, 3);
  assert.equal(await screen.on(), '');
  assert.match(await screen.frame(), /one/);
  await screen.press('pagedown', 'pagedown', 'pagedown', 'home');
  assert.match(await screen.frame(), /six/);
  await screen.press('return');
  assert.deepEqual(screen.opened, []);
});

function Acting({ did, opens }: Readonly<{ did: string[]; opens: boolean }>): ReactNode {
  useKeys(true, [{ key: 'x', label: 'remove', run: () => did.push('x') }]);
  const items = [row('alpha'), row('beta')];
  return <List items={items} keyOf={(item) => item.id} row={drawn} focused filterable onMenu={(item) => did.push(`menu ${item.id}`)} {...(opens ? { onOpen: (item: Row) => did.push(`open ${item.id}`) } : {})} />;
}

const filtered = async (context: TestContext, did: string[], opens: boolean): Promise<Rendered> => {
  const screen = await renderInShell(<Acting did={did} opens={opens} />, createHosts(createFakeLink(), 'x.y', {}), { width: 40, height: 10 });
  context.after(() => screen.destroy());
  await screen.press('/');
  await screen.type('bet');
  return screen;
};

test('enter leaves the writing of the filter, so that the letters act on the row again', async (context) => {
  const did: string[] = [];
  const screen = await filtered(context, did, true);
  await screen.press('return', 'x');
  assert.deepEqual(did, ['open beta', 'x']);
  assert.match(await screen.frame(), /\/ bet[\s\S]*› beta/);
  await screen.press('/', 'x');
  assert.match(await screen.frame(), /\/ betx[\s\S]*Nothing matches/);
  await screen.press('escape');
  assert.match(await screen.frame(), /alpha[\s\S]*› beta/);
});

test('in a list that opens nothing enter keeps the filter', async (context) => {
  const did: string[] = [];
  const screen = await filtered(context, did, false);
  assert.ok(screen.hints().some((hint) => hint.label === 'keep'));
  await screen.press('return', 'x');
  assert.deepEqual(did, ['x']);
  assert.match(await screen.frame(), /\/ bet/);
});

test('with nothing matching, enter stays in the filter: no key may act on a row that does not show', async (context) => {
  const did: string[] = [];
  const screen = await filtered(context, did, true);
  await screen.type('zz');
  await screen.press('return', 'x');
  assert.deepEqual(did, []);
  assert.match(await screen.frame(), /\/ betzzx[\s\S]*Nothing matches/);
});

test('a click on a row, with either button, leaves the writing of the filter too', async (context) => {
  for (const [press, opened] of [
    ['click', 'open beta'],
    ['rightClick', 'menu beta'],
  ] as const) {
    const did: string[] = [];
    const screen = await filtered(context, did, true);
    await screen[press]('beta');
    await screen.press('x');
    assert.deepEqual(did, [opened, 'x']);
    assert.match(await screen.frame(), /\/ bet[\s\S]*› beta/);
  }
});
