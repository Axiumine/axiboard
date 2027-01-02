// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { RefreshControl, Text } from 'react-native';

import { textsOf } from '@/activity/testing/press';
import { show, unmountAll } from '@/agents/testing/desktop';
import type { Card } from '@/sessions/view';
import { OverviewColumns } from '../OverviewColumns';

// The groups side by side, each a carousel that goes down: the cards in sight are those of the columns in sight.

jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/store/prefs', () => ({ loadPrefs: () => ({}), savePrefs: () => {} }));

type ListProps = { horizontal?: boolean; data: readonly unknown[]; onViewableItemsChanged: (seen: { viewableItems: { item: unknown }[] }) => void; onLayout?: (event: object) => void };
type Fiber = { memoizedProps: Partial<ListProps> | null; return: Fiber | null };
type Screen = Awaited<ReturnType<typeof show>>;

/** The lists around a text, the inner one first. */
function listsAround(screen: Screen, text: string): ListProps[] {
  const found: ListProps[] = [];
  const node = screen.container.queryAll((one) => one.type === 'Text' && one.children.join('').startsWith(text))[0]!;
  for (let at = node.unstable_fiber as unknown as Fiber | null; at; at = at.return) {
    const props = at.memoizedProps;
    if (props?.onViewableItemsChanged && props.data && !found.some(({ data }) => data === props.data)) found.push(props as ListProps);
  }
  return found;
}

const card = (id: string) => ({ id }) as Card;
const columns = [
  { key: 'shop', header: <Text>Shop</Text>, cards: [card('a'), card('b')], footer: <Text>+ 3 older</Text> },
  { key: 'site', header: <Text>Site</Text>, cards: [card('c')], footer: null },
];
const draw = (fit: boolean, onInView: (ids: ReadonlySet<string>) => void = () => {}) => <OverviewColumns columns={columns} width={400} cardHeight={320} fit={fit} onInView={onInView} refreshControl={<RefreshControl refreshing={false} />} renderCard={({ id }, height) => <Text>{`card ${id} ${height}`}</Text>} />;

afterEach(unmountAll);

describe('carousels that go down', () => {
  it('has each group with its heading, its cards at their height and what is older', async () => {
    expect(textsOf(await show(draw(false)))).toEqual(['Shop', 'card a 320', 'card b 320', '+ 3 older', 'Site', 'card c 320']);
  });

  it('shares the height of the column among its cards when they fit', async () => {
    const screen = await show(draw(true));
    await act(async () => listsAround(screen, 'card a')[0]!.onLayout!({ nativeEvent: { layout: { height: 812 } } }));
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['card a 400', 'card b 400', 'card c 320']));
  });

  it('tells the cards in sight, and none of a column that is out of it', async () => {
    const told: string[][] = [];
    const screen = await show(draw(false, (ids) => told.push([...ids])));
    const [shop, page] = listsAround(screen, 'card a') as [ListProps, ListProps];
    const [site] = listsAround(screen, 'card c') as [ListProps];
    const see = (list: ListProps, items: readonly unknown[]) => act(async () => list.onViewableItemsChanged({ viewableItems: items.map((item) => ({ item })) }));
    await see(shop, [card('a'), card('b')]);
    await see(site, [card('c')]);
    await see(page, columns);
    await see(shop, [card('b')]);
    await see(page, [columns[1]]);
    expect(told.slice(-3)).toEqual([['a', 'b', 'c'], ['b', 'c'], ['c']]);
  });
});
