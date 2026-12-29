// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a view holds that is not saved is not lost: every way off the view asks first, and quitting names it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useState, type ReactNode } from 'react';
import { App, createAppHosts } from '../../src/ui/app';
import type { ViewDefinition, ViewProps } from '../../src/ui/contract';
import { useKeys, useMayLeave, useShell, useUnsaved } from '../../src/ui/hooks';
import { TextField } from '../../src/ui/text-field';
import { createUnsaved, leaving, unsavedOf } from '../../src/ui/unsaved';
import { createDemoLink } from '../support/demo-data';
import { createFakeLink } from '../support/fake-link';
import { draw } from '../support/harness';
import { renderView } from '../support/render-view';

/** A view with a text of its own: ctrl+s saves it and goes back, ctrl+o shows another in its place. */
function Editor({ focused }: ViewProps): ReactNode {
  const [text, setText] = useState('');
  const [other, setOther] = useState(0);
  const { navigation } = useShell();
  const saved = useUnsaved(text ? 'the note' : null);
  const mayLeave = useMayLeave();
  useKeys(focused, [
    {
      key: 'ctrl+s',
      run: () => {
        saved();
        navigation.close();
      },
    },
    { key: 'ctrl+o', run: () => mayLeave(() => setOther((was) => was + 1)) },
  ]);
  return (
    <box flexDirection="column">
      <text>{`editor ${other}`}</text>
      <TextField value={text} onChange={setText} focused={focused} />
    </box>
  );
}

const Other = (): ReactNode => <text>the other view</text>;

const editor: ViewDefinition = { id: 'notes.editor', title: 'Editor', scope: 'app', component: Editor };
const other: ViewDefinition = { id: 'notes.other', title: 'Other', scope: 'app', component: Other };

test('nothing unsaved goes at once; something asks, and No keeps the view and its text', async () => {
  const screen = await renderView(editor, {}, createFakeLink(), { width: 70, height: 20 });
  const { navigation } = screen.hosts.navigation;
  await screen.run(() => navigation.close());
  await screen.run(() => navigation.open('notes.other', {}));
  assert.equal(screen.place().viewId, 'notes.other');
  await screen.run(() => navigation.close());

  await screen.type('abc');
  assert.deepEqual(unsavedOf(screen.hosts.unsaved), ['the note']);
  await screen.run(() => navigation.open('notes.editor', { focusOn: { line: '1' } }));
  assert.doesNotMatch(await screen.frame(), /Leave without saving/);
  await screen.run(() => navigation.open('notes.other', {}));
  assert.match(await screen.frame(), /Leave without saving\?[\s\S]*Not saved: the note[\s\S]*\[› No ‹\]/);
  await screen.press('return');
  assert.equal(screen.place().viewId, 'notes.editor');
  await screen.run(() => navigation.open('notes.other', {}));
  await screen.press('y');
  assert.equal(screen.place().viewId, 'notes.other');
  await screen.destroy();
});

test('what a view replaces within itself asks too; a view that saved leaves without asking', async () => {
  const screen = await renderView(editor, {}, createFakeLink(), { width: 70, height: 20 });
  await screen.press('ctrl+o');
  assert.match(await screen.frame(), /editor 1/);
  await screen.type('x');
  await screen.press('ctrl+o', 'n');
  assert.match(await screen.frame(), /editor 1/);
  await screen.press('ctrl+o', 'y');
  assert.match(await screen.frame(), /editor 2/);
  await screen.run(() => screen.hosts.navigation.navigation.open('notes.editor', { sessionId: 's' }));
  await screen.press('y');
  await screen.press('ctrl+s');
  assert.doesNotMatch(await screen.frame(), /Leave without saving/);
  await screen.destroy();
});

test('going is at once when no view holds anything', () => {
  const unsaved = createUnsaved();
  const went: string[] = [];
  unsaved.holders.add(() => null);
  leaving(unsaved, { confirm: () => assert.fail('no question'), prompt: () => assert.fail(), pick: () => assert.fail(), notice: () => assert.fail() }, () => went.push('gone'));
  assert.deepEqual([went, unsavedOf(unsaved)], [['gone'], []]);
});

test('a narrow terminal keeps the view under the side bar, and quitting names what would be lost', async () => {
  const hosts = createAppHosts([editor, other]);
  const quits: number[] = [];
  const screen = await draw(<App link={createDemoLink()} views={[editor, other]} hosts={hosts} prefixKey="ctrl+]" savePrefix={() => undefined} quit={() => quits.push(1)} />, { width: 80, height: 24 });
  await screen.press('tab');
  await screen.type('draft');
  await screen.press('ctrl+]', 'f');
  assert.match(await screen.frame(), /≡ Axiboard/);
  await screen.press('ctrl+]', 'f');
  assert.match(await screen.frame(), /draft/);
  await screen.press('ctrl+]', 'n');
  assert.match(await screen.frame(), /Leave without saving/);
  await screen.press('n', 'ctrl+]', 'q');
  assert.match(await screen.frame(), /Not saved, and lost: the[\s\S]*note[\s\S]*\[› No ‹\]/);
  await screen.press('return');
  assert.deepEqual(quits, []);
  await screen.press('ctrl+]', 'q', 'y');
  assert.deepEqual(quits, [1]);
  await screen.destroy();
});
