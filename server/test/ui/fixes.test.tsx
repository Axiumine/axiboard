// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a review found the components must do: hold the item, follow the field, take the best match, mend a cut diff,
// and keep the views only others open out of the tabs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useState, type ReactNode } from 'react';
import type { ViewDefinition } from '../../src/ui/contract';
import { DiffView } from '../../src/ui/diff-view';
import { CUT_MARK, isCut, splitDiff } from '../../src/ui/diff-split';
import { Form, type Field } from '../../src/ui/form';
import { List } from '../../src/ui/list';
import { commandsOf } from '../../src/ui/palette-model';
import { tabsFor, viewsFirst } from '../../src/ui/tabs-model';
import { TextField } from '../../src/ui/text-field';
import { createFakeLink } from '../support/fake-link';
import { createHosts, renderInShell, type Rendered } from '../support/render-view';

const draw = (node: ReactNode, height = 10): Promise<Rendered> => renderInShell(node, createHosts(createFakeLink(), 'x.y', {}), { width: 60, height });

test('before the first move the cursor holds its item, not its place', async () => {
  const state: { set?: (items: string[]) => void } = {};
  const opened: string[] = [];
  function Probe(): ReactNode {
    const [items, setItems] = useState(['first', 'second']);
    state.set = setItems;
    return <List items={items} keyOf={(item) => item} row={(item) => ({ title: item })} focused onOpen={(item) => opened.push(item)} />;
  }
  const screen = await draw(<Probe />);
  await screen.run(() => state.set?.(['new', 'first', 'second']));
  await screen.press('return');
  assert.deepEqual(opened, ['first']);
  await screen.destroy();
});

test('a form scrolls to the field that has the keyboard', async () => {
  const fields: Field[] = Array.from({ length: 12 }, (_, at) => ({ id: `f${at}`, label: `Field ${at}`, kind: 'switch', value: false }));
  const screen = await draw(<Form fields={fields} focused />, 6);
  for (let at = 0; at < 9; at += 1) await screen.press('tab');
  assert.ok((await screen.frame()).includes('› Field 9'));
  await screen.destroy();
});

test('a text of many lines shows what the view puts in it', async () => {
  const state: { set?: (value: string) => void } = {};
  function Probe(): ReactNode {
    const [value, setValue] = useState('typed');
    state.set = setValue;
    return <TextField value={value} onChange={setValue} focused multiline />;
  }
  const screen = await draw(<Probe />);
  await screen.run(() => state.set?.('read from the computer'));
  assert.ok((await screen.frame()).includes('read from the computer'));
  await screen.destroy();
});

test('a text the view puts in a field is not taken for one the user wrote', async () => {
  const state: { set?: (value: string) => void } = {};
  const written: string[] = [];
  function Probe({ multiline }: Readonly<{ multiline: boolean }>): ReactNode {
    const [value, setValue] = useState('');
    state.set = setValue;
    return <TextField value={value} onChange={(next) => written.push(next)} focused multiline={multiline} />;
  }
  for (const multiline of [false, true]) {
    const screen = await draw(<Probe multiline={multiline} />);
    await screen.run(() => state.set?.('suggested'));
    assert.ok((await screen.frame()).includes('suggested'));
    await screen.destroy();
  }
  assert.deepEqual(written, []);
});

test('an error a key raises stays past that key, and goes with the next one', async () => {
  const screen = await draw(<box />);
  const { dialogs } = screen.hosts.dialogs;
  await screen.run(() => screen.setup.renderer.keyInput.on('keypress', (key) => key.name === 'e' && dialogs.notice('Broke', 'error')));
  await screen.press('e');
  assert.ok((await screen.frame()).includes('Error: Broke'));
  await screen.press('x');
  assert.ok(!(await screen.frame()).includes('Broke'));
  await screen.destroy();
});

test('typing in a list to pick goes to the best match', async () => {
  const screen = await draw(<box />, 20);
  const { dialogs } = screen.hosts.dialogs;
  const state: { answer?: Promise<string | null> } = {};
  await screen.run(() => {
    state.answer = dialogs.pick({
      title: 'Do',
      initial: 'close',
      choices: [
        { id: 'close', title: 'Close session' },
        { id: 'closed', title: 'Closed things', disabled: true },
        { id: 'list', title: 'Sessions' },
      ],
    });
  });
  await screen.type('sess');
  await screen.press('return');
  assert.equal(await state.answer, 'list');
  await screen.run(() => {
    state.answer = dialogs.pick({ title: 'Do', choices: [{ id: 'closed', title: 'Closed', disabled: true }] });
  });
  await screen.type('clo');
  await screen.press('return', 'escape');
  assert.equal(await state.answer, null);
  await screen.destroy();
});

test('a diff the engine cut is mended and says so', async () => {
  const head = '--- a/a\n+++ b/a\n';
  const cut = `${head}@@ -1,9 +1,9 @@\n one\n-two\n+2\n+half a li${CUT_MARK}\n`;
  assert.equal(isCut(cut), true);
  assert.equal(splitDiff(cut)[0]?.diff, `${head}@@ -1,2 +1,2 @@\n one\n-two\n+2\n`);
  assert.equal(splitDiff(`${head}@@ -1,9 +1,9 @@\n on${CUT_MARK}\n`)[0]?.diff, head);
  assert.equal(splitDiff(`${head}@@ -1${CUT_MARK}\n`)[0]?.diff, head);
  const screen = await draw(<DiffView diff={cut} focused />);
  const frame = await screen.frame();
  assert.ok(frame.includes('+ 2') && frame.includes('its end is cut'), frame);
  await screen.destroy();
});

test('a diff of a file with CRLF lines draws no row of its own for them, and no bar with nothing to scroll', async () => {
  const screen = await draw(<DiffView diff={'--- a/a\r\n+++ b/a\r\n@@ -1 +1 @@\r\n-x\r\n+y\r\n'} focused />, 8);
  const lines = (await screen.frame()).split('\n').map((line) => line.trim());
  assert.deepEqual(lines.slice(0, 4), ['a', '1 - x', '1 + y', '']);
  assert.ok(!lines.join('').includes('█'));
  await screen.destroy();
});

test('a view only others open has no tab and no palette row until it is on screen', () => {
  const view = (id: string, hidden?: boolean): ViewDefinition => ({ id, title: id, scope: 'app', component: () => null, ...(hidden ? { hidden } : {}) });
  const views = [view('files.editor', true), view('files.tree')];
  const ids = (current: string): string[] => tabsFor(views, current, {}).map((one) => one.id);
  assert.deepEqual(ids('files.tree'), ['files.tree']);
  assert.deepEqual(ids('files.editor'), ['files.editor', 'files.tree']);
  assert.equal(viewsFirst(views), 'files.tree');
  const commands = commandsOf({ views, target: {}, data: { projects: [], folders: [] }, open: () => undefined, actions: [] });
  assert.deepEqual(
    commands.map((command) => command.id),
    ['view:files.tree'],
  );
});
