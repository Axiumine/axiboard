// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The second line of a row of the side bar: what is asked first, what follows only where there is room.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SidebarRowText } from '../../src/ui/sidebar-row';
import type { SidebarRow } from '../../src/ui/sidebar-model';
import { createFakeLink } from '../support/fake-link';
import { createHosts, renderInShell } from '../support/render-view';

const row = (title: string, more?: string): SidebarRow => ({ key: title, title, more, indent: 0, target: {}, heading: true, below: true });

async function shown(line: SidebarRow, width: number): Promise<string> {
  const screen = await renderInShell(
    <box flexDirection="row" width={width} height={1}>
      <SidebarRowText row={line} selected={false} wide={false} />
    </box>,
    createHosts(createFakeLink(), 'x.y', {}),
    { width: 60, height: 4 },
  );
  const first = (await screen.frame()).split('\n')[0] ?? '';
  await screen.destroy();
  return first.trimEnd();
}

test('both are said where they fit, else what is asked, cut with an ellipsis when even that does not', async () => {
  const asks = row('asks for a permission', 'beta');
  assert.equal(await shown(asks, 40), 'asks for a permission · beta');
  assert.equal(await shown(asks, 24), 'asks for a permission');
  assert.equal(await shown(asks, 12), 'asks for a …');
  assert.equal(await shown(row('wants to run'), 40), 'wants to run');
});
