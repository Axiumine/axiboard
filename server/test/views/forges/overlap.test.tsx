// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The requests that change the same files (overlap.tsx).
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { ReactNode } from 'react';
import type { Overlaps } from '../../../../src/common/pr-overlap';
import { overlapLine, OverlapPage, useOverlap, type OverlapAsked } from '../../../src/views/forges/overlap';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { REF } from '../../support/forges';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';

const FOUND: Overlaps = { ok: true, incomplete: true, items: [{ number: 2, title: 'Other work', url: 'https://example.test/2', files: ['a.ts', 'b.ts'] }] };

function Probe({ asked }: Readonly<{ asked: OverlapAsked }>): ReactNode {
  const found = useOverlap(asked);
  return <text>{found ? overlapLine(found, asked.forge) : 'nothing'}</text>;
}

async function show(t: TestContext, node: ReactNode, link: FakeLink): Promise<Rendered> {
  const screen = await renderInShell(node, createHosts(link, 'test', {}), { width: 100, height: 20 });
  t.after(screen.destroy);
  return screen;
}

const asked: OverlapAsked = { ref: REF, forge: 'github', number: 1, open: true };

test('the line says how many, and nothing is said otherwise', async (t) => {
  const link = createFakeLink({}, { computer: { 'get-overlapping-pulls': FOUND } });
  const screen = await show(t, <Probe asked={asked} />, link);
  assert.match(await screen.frame(), /1 open pull request changes the same files/);
  assert.deepEqual(link.callsOf('get-overlapping-pulls')[0], ['p1', '/work/repo', { forge: 'github', remote: undefined, number: 1 }]);
  for (const answered of [{ ok: true, incomplete: false, items: [] }, { error: 'no' }, null]) {
    const none = await show(t, <Probe asked={asked} />, createFakeLink({}, { computer: { 'get-overlapping-pulls': answered } }));
    assert.match(await none.frame(), /nothing/);
  }
  const closed = createFakeLink();
  await show(t, <Probe asked={{ ...asked, ref: { ...REF, remote: 'up' }, open: false }} />, closed);
  assert.equal(closed.calls.length, 0);
});

test('the page lists each with its shared files, and enter opens it', async (t) => {
  const opened: number[] = [];
  const screen = await show(t, <OverlapPage found={FOUND} forge="gitlab" focused onOpen={(number) => opened.push(number)} />, createFakeLink());
  const frame = await screen.frame();
  for (const part of [/1 open merge request changes/, /!2 Other work/, /2 shared files/, /b\.ts/, /Not every open merge request and file was compared\./]) assert.match(frame, part);
  await screen.press('down', 'return');
  assert.deepEqual(opened, [2]);
  const whole = await show(t, <OverlapPage found={{ ...FOUND, incomplete: false }} forge="github" focused onOpen={() => undefined} />, createFakeLink());
  assert.doesNotMatch(await whole.frame(), /Not every/);
});
