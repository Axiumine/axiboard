// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The lists, tables, tabs and the other parts a view is made of, drawn on OpenTUI's test renderer.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertInOrder } from '../support/in-order';
import { useState, type ReactNode } from 'react';
import { List, type ListRow } from '../../src/ui/list';
import { Split } from '../../src/ui/split';
import { State } from '../../src/ui/state';
import { Table, type Column } from '../../src/ui/table';
import { Tabs } from '../../src/ui/tabs';
import { createFakeLink } from '../support/fake-link';
import { createHosts, renderInShell, type Rendered } from '../support/render-view';
import type { ScreenOptions } from '../support/harness';

const draw = (node: ReactNode, size: ScreenOptions = { width: 60, height: 10 }): Promise<Rendered> => renderInShell(node, createHosts(createFakeLink(), 'x.y', {}), size);

interface Item {
  readonly id: string;
  readonly name: string;
  readonly note?: string;
}

const items: Item[] = Array.from({ length: 30 }, (_, at) => ({ id: `i${at}`, name: `item ${at}`, ...(at % 2 ? {} : { note: 'even' }) }));
const rowOf = (item: Item): ListRow => ({ title: item.name, detail: item.note, ...(item.id === 'i1' ? { mark: '●', tone: 'ok' as const } : {}), ...(item.id === 'i2' ? { tone: 'warning' as const, indent: 2 } : {}) });
const keyOf = (item: Item): string => item.id;
const chosen = (frame: string): string => /› +(?:● )?(item \d+)/.exec(frame)?.[1] ?? '';

test('a list moves its cursor with the keys, scrolls, filters and opens', async () => {
  const selected: string[] = [];
  const opened: string[] = [];
  const screen = await draw(<List items={items} keyOf={keyOf} row={rowOf} focused filterable onSelect={(item) => selected.push(item.id)} onOpen={(item) => opened.push(item.id)} />);
  assert.equal(chosen(await screen.frame()), 'item 0');
  assert.deepEqual(
    screen.hints().map((hint) => hint.label),
    ['move', 'open', 'filter'],
  );
  await screen.press('down', 'j');
  assert.equal(chosen(await screen.frame()), 'item 2');
  await screen.press('up', 'k', 'up');
  assert.equal(chosen(await screen.frame()), 'item 0');
  await screen.press('end');
  assert.equal(chosen(await screen.frame()), 'item 29');
  await screen.press('home', 'pagedown');
  assert.notEqual(chosen(await screen.frame()), 'item 0');
  await screen.press('pageup', 'shift+g', 'g', 'return');
  assert.deepEqual(opened, ['i0']);
  assert.equal(selected.at(-1), 'i0');

  await screen.press('/');
  await screen.type('item 2');
  assert.match(await screen.frame(), /\/ item 2/);
  await screen.press('j');
  assert.match(await screen.frame(), /Nothing matches/);
  await screen.press('return', 'escape');
  assert.doesNotMatch(await screen.frame(), /Nothing matches/);
  await screen.destroy();
});

test('a list with a filter keeps it after the field loses the keyboard', async () => {
  function Probe(): ReactNode {
    const [focused, setFocused] = useState(true);
    return (
      <box flexDirection="column" flexGrow={1} onMouseDown={() => setFocused(false)}>
        <text>leave</text>
        <List items={items} keyOf={keyOf} row={rowOf} focused={focused} filterable />
      </box>
    );
  }
  const screen = await draw(<Probe />);
  await screen.press('/');
  await screen.type('9');
  await screen.click('leave');
  assert.match(await screen.frame(), /\/ 9/);
  assert.deepEqual(screen.hints(), []);
  await screen.destroy();
});

test('a click selects, a click on the selected opens, and the wheel moves', async () => {
  const opened: string[] = [];
  const screen = await draw(<List items={items} keyOf={keyOf} row={rowOf} focused onOpen={(item) => opened.push(item.id)} />);
  await screen.click('item 3');
  assert.equal(chosen(await screen.frame()), 'item 3');
  assert.deepEqual(opened, []);
  await screen.click('item 3');
  assert.deepEqual(opened, ['i3']);
  await screen.run(() => screen.setup.mockMouse.scroll(5, 2, 'down'));
  assert.equal(chosen(await screen.frame()), 'item 6');
  await screen.run(() => screen.setup.mockMouse.scroll(5, 2, 'up'));
  await screen.run(() => screen.setup.mockMouse.scroll(5, 2, 'left'));
  assert.equal(chosen(await screen.frame()), 'item 3');
  await screen.destroy();
});

test('a list that opens on a click does so at once, and one with nothing says so', async () => {
  const opened: string[] = [];
  const at = await draw(<List items={items} keyOf={keyOf} row={rowOf} focused openOnClick onOpen={(item) => opened.push(item.id)} />);
  await at.click('item 2');
  assert.deepEqual(opened, ['i2']);
  await at.click('item 2');
  await at.destroy();

  const plain = await draw(<List items={items} keyOf={keyOf} row={rowOf} focused />);
  await plain.click('item 0');
  await plain.press('return');
  assert.deepEqual(
    plain.hints().map((hint) => hint.label),
    ['move'],
  );
  await plain.destroy();

  const empty = await draw(<List items={[]} keyOf={keyOf} row={rowOf} focused empty="No sessions" />);
  // Where the rows would be: at the top, not under the room left for them.
  assert.ok((await empty.frame()).split('\n')[0]?.includes('No sessions'));
  await empty.press('down', 'return', 'end');
  await empty.destroy();

  const silent = await draw(<List items={[]} keyOf={keyOf} row={rowOf} focused={false} />);
  assert.doesNotMatch(await silent.frame(), /\w/);
  await silent.destroy();
});

test('the selection follows its item when the list changes, and a view may keep it itself', async () => {
  const state: { setItems?: (next: Item[]) => void; setSelected?: (id: string) => void } = {};
  const heard: string[] = [];
  function Probe(): ReactNode {
    const [shown, setItems] = useState(items.slice(0, 5));
    const [selected, setSelected] = useState<string | null>('i3');
    state.setItems = setItems;
    state.setSelected = setSelected;
    return (
      <List
        items={shown}
        keyOf={keyOf}
        row={rowOf}
        focused
        selected={selected}
        onSelect={(item) => {
          heard.push(item.id);
          setSelected(item.id);
        }}
        textOf={(item) => `${item.name} extra`}
        filterable
      />
    );
  }
  const screen = await draw(<Probe />);
  assert.equal(chosen(await screen.frame()), 'item 3');
  await screen.press('down', 'down');
  assert.equal(chosen(await screen.frame()), 'item 4');
  assert.deepEqual(heard, ['i3', 'i4']);
  await screen.run(() => state.setItems?.(items.slice(2, 6).reverse()));
  assert.equal(chosen(await screen.frame()), 'item 4');
  await screen.run(() => state.setItems?.(items.slice(0, 2)));
  assert.match(chosen(await screen.frame()), /item [01]/);
  await screen.press('/');
  await screen.type('extra');
  assert.doesNotMatch(await screen.frame(), /Nothing matches/);
  await screen.destroy();
});

test('a row gives its detail the room its title leaves, and its title the room the detail leaves', async () => {
  const rows: readonly ListRow[] = [
    { title: 'Short', detail: 'd'.repeat(44) },
    { title: 't'.repeat(44), detail: 'brief' },
    { title: 'T'.repeat(80), detail: 'D'.repeat(90) },
  ];
  const screen = await draw(<List items={rows} keyOf={(row) => row.title} row={(row) => row} focused />);
  const [short = '', long = '', both = ''] = (await screen.frame()).split('\n');
  assert.match(short, /Short +d{44}/);
  assert.match(long, /t{44} +brief/);
  // Neither fits: each has half of the row.
  assertInOrder(both, 'T'.repeat(29), 'D'.repeat(8));
  assert.match(both, /\.\.\./);
  await screen.destroy();
});

test('a title of wide characters is measured by the columns it takes, not by how many they are', async () => {
  // 20 characters over 40 columns, beside 25 over 25: both fit in the row.
  const rows: readonly ListRow[] = [{ title: '漢'.repeat(20), detail: 'd'.repeat(25) }];
  const screen = await draw(<List items={rows} keyOf={(row) => row.title} row={(row) => row} focused />, { width: 80, height: 4 });
  const [line = ''] = (await screen.frame()).split('\n');
  assert.ok(line.replaceAll(' ', '').includes(`${'漢'.repeat(20)}${'d'.repeat(25)}`), line);
  await screen.destroy();
});

test('a table shows its columns under their titles and moves as a list', async () => {
  const columns: Column<Item>[] = [
    { title: 'Id', width: 5, text: (item) => item.id, align: 'right' },
    { title: 'Name', text: (item) => item.name, tone: (item) => (item.id === 'i1' ? 'danger' : undefined) },
  ];
  const opened: string[] = [];
  const screen = await draw(<Table items={items} keyOf={keyOf} columns={columns} focused filterable onOpen={(item) => opened.push(item.id)} />);
  assert.match(await screen.frame(), /Id +Name/);
  await screen.press('down', 'return', 'down');
  assert.deepEqual(opened, ['i1']);
  await screen.press('/');
  await screen.type('nothing here');
  assert.match(await screen.frame(), /Nothing matches/);
  await screen.destroy();

  const searched = await draw(<Table items={items} keyOf={keyOf} columns={columns} focused openOnClick empty="None" filterable textOf={(item) => item.note ?? ''} />);
  await searched.press('/');
  await searched.type('even');
  assert.match(await searched.frame(), /item 2/);
  await searched.destroy();

  const none = await draw(<Table items={[]} keyOf={keyOf} columns={columns} focused empty="None" />);
  assert.match(await none.frame(), /None/);
  await none.destroy();
});

test('tabs change with the arrows and a click, and show the ones around the active one', async () => {
  const tabs = Array.from({ length: 12 }, (_, at) => ({ id: `t${at}`, title: `Tab ${at}` }));
  function Probe(): ReactNode {
    const [active, setActive] = useState('t0');
    return (
      <box flexDirection="column">
        <Tabs tabs={tabs} active={active} onChange={setActive} focused />
        <text>{`on ${active}`}</text>
      </box>
    );
  }
  const screen = await draw(<Probe />, { width: 40, height: 3 });
  const has = async (...words: string[]): Promise<void> => {
    const frame = await screen.frame();
    for (const word of words) assert.ok(frame.includes(word), `${word} in ${frame}`);
  };
  await has('Tab 0', '›', 'on t0');
  await screen.press('left');
  await has('‹', 'Tab 11', 'on t11');
  await screen.click('‹');
  await has('on t10');
  await screen.press('right', 'right', 'right');
  assert.match(await screen.frame(), /on t1/);
  await screen.click('Tab 2');
  assert.match(await screen.frame(), /on t2/);
  await screen.click('›');
  assert.match(await screen.frame(), /on t3/);
  await screen.destroy();

  const none = await draw(<Tabs tabs={[]} active="gone" onChange={() => assert.fail('no tab to go to')} focused />);
  await none.press('right');
  await none.destroy();
});

test('a split shows both sides, and one when there is no room for two', async () => {
  const sides: string[] = [];
  const split = (side: 'left' | 'right'): ReactNode => <Split side={side} left={<text>the list</text>} right={<text>the detail</text>} onSide={(one) => sides.push(one)} />;
  const wide = await draw(split('right'), { width: 100, height: 4 });
  assert.match(await wide.frame(), /the list.*│the detail/);
  await wide.click('the list');
  await wide.click('the detail');
  assert.deepEqual(sides, ['left', 'right']);
  await wide.destroy();
  const narrow = await draw(<Split side="left" ratio={0.5} left={<text>the list</text>} right={<text>the detail</text>} />, { width: 60, height: 4 });
  assert.match(await narrow.frame(), /the list/);
  assert.doesNotMatch(await narrow.frame(), /the detail/);
  await narrow.click('the list');
  await narrow.destroy();
});

test('state says what is loading, what failed and what is empty, and keeps what was read', async () => {
  const shows = async (of: { data: readonly string[] | undefined; error: string | null; loading: boolean }, empty?: string): Promise<string> => {
    const screen = await draw(
      <State of={of} {...(empty ? { empty } : {})}>
        {(data) => <text>{`rows ${data.join(',')}`}</text>}
      </State>,
    );
    const frame = await screen.frame();
    await screen.destroy();
    return frame;
  };
  assert.match(await shows({ data: undefined, error: null, loading: true }), /Loading…/);
  assert.match(await shows({ data: undefined, error: 'no disk', loading: false }), /Error: no disk/);
  assert.match(await shows({ data: undefined, error: null, loading: false }), /Nothing here/);
  assert.match(await shows({ data: undefined, error: null, loading: false }, 'No rows'), /No rows/);
  assert.match(await shows({ data: [], error: null, loading: false }, 'No rows'), /No rows/);
  assert.match(await shows({ data: [], error: null, loading: false }), /rows/);
  assert.match(await shows({ data: ['a'], error: 'late', loading: false }, 'No rows'), /Error: late[\s\S]*rows a/);
  const custom = await draw(
    <State of={{ data: { count: 0 }, error: null, loading: false }} empty="Nothing counted" isEmpty={(data) => data.count === 0}>
      {(data) => <text>{data.count}</text>}
    </State>,
  );
  assert.match(await custom.frame(), /Nothing counted/);
  await custom.destroy();
});
