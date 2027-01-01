// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pages read after the first one of a list.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { useEffect, useState, type ReactNode } from 'react';
import { uniqueById, useListed, useMore, type More } from '../../../src/views/forges/more';
import { createFakeLink } from '../../support/fake-link';
import { createHosts, renderInShell } from '../../support/render-view';
import { Message } from '../../../src/ui/state';

function Pages({ name, hold }: Readonly<{ name: string; hold: (more: More<string>) => void }>): ReactNode {
  const more = useMore<string>(name);
  useEffect(() => {
    hold(more);
  });
  return <Message text={`pages: ${more.pages.join(',')}`} />;
}

async function show(t: TestContext) {
  const held: { more?: More<string> } = {};
  const hosts = createHosts(createFakeLink(), 'github.actions', {});
  const screen = await renderInShell(
    <Pages
      name="a"
      hold={(more) => {
        held.more = more;
      }}
    />,
    hosts,
    { width: 60, height: 10 },
  );
  t.after(screen.destroy);
  const more = (): More<string> => {
    assert.ok(held.more);
    return held.more;
  };
  return { screen, hosts, more };
}

test('pages are added one at a time, and dropped', async (t) => {
  const { screen, more } = await show(t);
  let reads = 0;
  const read = (page: string) => () => {
    reads += 1;
    return Promise.resolve(page);
  };
  await screen.run(() => {
    more().load(read('two'));
    // Asked again before the first answered: nothing more is read.
    more().load(read('two again'));
  });
  await screen.run(() => more().load(read('three')));
  assert.match(await screen.frame(), /pages: two,three/);
  assert.equal(reads, 2);
  await screen.run(() => more().drop());
  assert.doesNotMatch(await screen.frame(), /two/);
});

test('a page that cannot be read is said, and another may be asked for', async (t) => {
  const { screen, hosts, more } = await show(t);
  const said: string[] = [];
  t.mock.method(hosts.dialogs.dialogs, 'notice', (text: string) => said.push(text));
  await screen.run(() => more().load(() => Promise.reject(new Error('No more'))));
  await screen.run(() => more().load(() => Promise.resolve('two')));
  assert.deepEqual(said, ['No more']);
  assert.match(await screen.frame(), /pages: two/);
});

test('each item shows once', () => {
  assert.deepEqual(
    uniqueById([
      [{ id: 1 }, { id: 2 }],
      [{ id: 2 }, { id: 3 }],
    ]),
    [{ id: 1 }, { id: 2 }, { id: 3 }],
  );
});

test('with later pages loaded, what new items push off the first page stays', async (t) => {
  type Items = { id: number }[];
  const held: { put?: (first: number[], later: number[][]) => void } = {};
  const of = (ids: number[]): Items => ids.map((id) => ({ id }));
  function Listed(): ReactNode {
    const [pages, setPages] = useState({ first: of([4, 3]), later: [of([2, 1])] });
    useEffect(() => {
      held.put = (first, later) => setPages({ first: of(first), later: later.map(of) });
    });
    const items = useListed(pages.first, pages.later);
    return <Message text={`items: ${items.map((item) => item.id).join(',')}`} />;
  }
  const screen = await renderInShell(<Listed />, createHosts(createFakeLink(), 'github.actions', {}), { width: 60, height: 10 });
  t.after(screen.destroy);
  assert.match(await screen.frame(), /items: 4,3,2,1/);
  await screen.run(() => held.put?.([5, 4], [[2, 1]]));
  assert.match(await screen.frame(), /items: 5,4,3,2,1/);
  // One that is gone from within the first page is gone.
  await screen.run(() => held.put?.([6, 4], [[2, 1]]));
  assert.match(await screen.frame(), /items: 6,4,3,2,1/);
  // With no later page there is no gap: the first page is all there is.
  await screen.run(() => held.put?.([7, 6], []));
  assert.match(await screen.frame(), /items: 7,6\s*$/m);
});

test('another list has none of the pages of the one before', async (t) => {
  const held: { more?: More<string>; rename?: (name: string) => void } = {};
  function Switching(): ReactNode {
    const [name, rename] = useState('a');
    useEffect(() => {
      held.rename = rename;
    }, []);
    return (
      <Pages
        name={name}
        hold={(more) => {
          held.more = more;
        }}
      />
    );
  }
  const screen = await renderInShell(<Switching />, createHosts(createFakeLink(), 'github.actions', {}), { width: 60, height: 10 });
  t.after(screen.destroy);
  await screen.run(() => held.more?.load(() => Promise.resolve('two')));
  await screen.run(() => held.rename?.('b'));
  assert.doesNotMatch(await screen.frame(), /two/);
  await screen.run(() => held.more?.load(() => Promise.resolve('other')));
  assert.match(await screen.frame(), /pages: other/);
});
