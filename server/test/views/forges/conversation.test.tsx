// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A conversation (src/views/forges/conversation.tsx) and the pages of a view (pages.tsx).
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { ReactNode } from 'react';
import { Conversation, type Entry } from '../../../src/views/forges/conversation';
import { usePages, type Pages } from '../../../src/views/forges/hooks';
import { PageStack } from '../../../src/views/forges/pages';
import { createFakeLink } from '../../support/fake-link';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';

const ENTRIES: readonly Entry[] = [
  { key: 'a', row: { title: 'First entry' }, body: 'Alpha text' },
  { key: 'b', row: { title: 'Second entry' }, body: 'Beta text' },
];

async function show(t: TestContext, node: ReactNode): Promise<Rendered> {
  const screen = await renderInShell(node, createHosts(createFakeLink(), 'test', {}), { width: 80, height: 24 });
  t.after(() => screen.destroy());
  return screen;
}

test('the entry under the cursor is read below, opened with enter, and tab gives the keyboard to its text', async (t) => {
  const selected: string[] = [];
  const opened: string[] = [];
  const screen = await show(t, <Conversation entries={ENTRIES} focused facts={['A fact line']} onOpen={(entry) => opened.push(entry.key)} onSelect={(entry) => selected.push(entry.key)} />);
  const first = await screen.frame();
  assert.match(first, /A fact line/);
  assert.match(first, /Alpha text/);
  await screen.press('down');
  assert.match(await screen.frame(), /Beta text/);
  assert.equal(selected.at(-1), 'b');
  await screen.press('return');
  assert.deepEqual(opened, ['b']);
  await screen.press('tab');
  assert.ok(screen.hints().some((hint) => hint.label === 'the list'));
  await screen.press('up', 'return');
  assert.deepEqual(opened, ['b']);
  assert.equal(selected.at(-1), 'b');
  await screen.press('tab');
  assert.ok(screen.hints().some((hint) => hint.label === 'read'));
});

test('a conversation needs no listener of the selection, and says when there is nothing', async (t) => {
  const screen = await show(t, <Conversation entries={ENTRIES} focused onOpen={() => undefined} />);
  await screen.press('down');
  assert.match(await screen.frame(), /Beta text/);
  const bare = await show(t, <Conversation entries={[]} focused onOpen={() => undefined} />);
  assert.match(await bare.frame(), /Nothing here yet/);
  const named = await show(t, <Conversation entries={[]} focused onOpen={() => undefined} empty="No comments" />);
  assert.match(await named.frame(), /No comments/);
});

test("others' words are drawn without their codes", async (t) => {
  const hostile: readonly Entry[] = [{ key: 'a', row: { title: 'Ti\u001b[31mtle', detail: 'de\u0007tail' }, body: 'Bo\u001b]0;x\u0007dy' }];
  const screen = await show(t, <Conversation entries={hostile} focused facts={['Fa\u001b[2Jct']} onOpen={() => undefined} />);
  const frame = await screen.frame();
  for (const part of [/Title/, /detail/, /Body/, /Fact/]) assert.match(frame, part);
});

test('only the page on top shows and has the keyboard', async (t) => {
  const seen: { pages?: Pages<string> } = {};
  const live = new Map<string, boolean>();
  function Stack() {
    const pages = usePages<string>(() => ['under'], true);
    seen.pages = pages;
    return (
      <PageStack pages={pages} focused>
        {(page, focused) => {
          live.set(page, focused);
          return <text>{`page ${page}`}</text>;
        }}
      </PageStack>
    );
  }
  const screen = await show(t, <Stack />);
  assert.match(await screen.frame(), /page under/);
  assert.equal(live.get('under'), true);
  await screen.run(() => seen.pages?.open('over'));
  const frame = await screen.frame();
  assert.match(frame, /page over/);
  assert.doesNotMatch(frame, /page under/);
  assert.equal(live.get('under'), false);
  assert.equal(live.get('over'), true);
});
