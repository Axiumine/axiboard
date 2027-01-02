// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A title or a name that others wrote hides nothing of itself, in a list, a table, a heading, a dialog and the side bar:
// a carriage return or a sequence in one is not drawn, whatever view gives it as it is.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { ReactNode } from 'react';
import { List, Message, Table } from '../../src/ui/kit';
import { SidebarRowText } from '../../src/ui/sidebar-row';
import type { SidebarRow } from '../../src/ui/sidebar-model';
import { createFakeLink } from '../support/fake-link';
import { createHosts, renderInShell, type Rendered } from '../support/render-view';

const HOSTILE = 'start-of-it\rEND\u001b[2K';
const WHOLE = 'start-of-itEND';

async function draw(t: TestContext, node: ReactNode): Promise<Rendered> {
  const screen = await renderInShell(node, createHosts(createFakeLink(), 'x.y', {}), { width: 100, height: 20 });
  t.after(() => screen.destroy());
  return screen;
}

const drawn = async (t: TestContext, node: ReactNode): Promise<string> => (await draw(t, node)).frame();

test('the row of a list draws its title, its detail and its state whole', async (t) => {
  const row = () => ({ title: `title ${HOSTILE}`, detail: `detail ${HOSTILE}`, state: `state ${HOSTILE}` });
  const frame = await drawn(t, <List items={['a']} keyOf={(one) => one} row={row} focused />);
  for (const name of ['title', 'detail', 'state']) assert.ok(frame.includes(`${name} ${WHOLE}`), name);
});

test('a cell of a table and a heading draw their words whole', async (t) => {
  assert.ok((await drawn(t, <Table items={['a']} keyOf={(one) => one} columns={[{ title: 'Name', text: () => HOSTILE }]} focused />)).includes(WHOLE));
  assert.ok((await drawn(t, <Message text={HOSTILE} />)).includes(WHOLE));
});

test('the title of a dialog is drawn whole', async (t) => {
  const screen = await draw(t, <text>behind</text>);
  await screen.run(() => {
    void screen.hosts.dialogs.dialogs.confirm({ title: HOSTILE, text: 'Go on?' });
  });
  assert.ok((await screen.frame()).includes(WHOLE));
});

test('a row of the side bar draws its name whole, on its first line and on its second', async (t) => {
  const line: SidebarRow = { key: 'k', title: HOSTILE, indent: 0, target: {} };
  for (const row of [line, { ...line, below: true, more: `more ${HOSTILE}` }]) {
    const frame = await drawn(
      t,
      <box flexDirection="row" width={80} height={1}>
        <SidebarRowText row={row} selected={false} columns={80} />
      </box>,
    );
    assert.ok(frame.includes(WHOLE));
  }
});

test('what the side bar says beside a name, as a branch or what is waited for, is drawn whole too', async (t) => {
  const line: SidebarRow = { key: 'k', title: 'a', indent: 0, target: {} };
  for (const row of [
    { ...line, detail: HOSTILE },
    { ...line, branch: HOSTILE },
  ]) {
    const frame = await drawn(
      t,
      <box flexDirection="row" width={80} height={1}>
        <SidebarRowText row={row} selected={false} columns={80} />
      </box>,
    );
    assert.ok(frame.includes(WHOLE), frame);
  }
});
