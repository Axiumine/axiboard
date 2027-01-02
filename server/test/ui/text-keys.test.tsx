// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys of a text, as the desktop's fields have them: Home, End, with Ctrl and Shift, undo and redo, and where the
// caret stays when the text is changed from outside.
import { InputRenderable } from '@opentui/core';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useState } from 'react';
import { edgeOf, keptCursor } from '../../src/ui/text-cursor';
import { TextField } from '../../src/ui/text-field';
import { createFakeLink } from '../support/fake-link';
import { createHosts, renderInShell, type Rendered } from '../support/render-view';

interface Field extends Rendered {
  /** What the field holds, as it last said. */
  readonly written: () => string;
  /** Changes the value from outside the field. */
  readonly give: (value: string) => Promise<void>;
}

async function field(initial: string, multiline: boolean): Promise<Field> {
  let written = initial;
  let given: (value: string) => void;
  function Probe() {
    const [value, setValue] = useState(initial);
    given = (next) => {
      written = next;
      setValue(next);
    };
    return <TextField value={value} onChange={given} focused multiline={multiline} />;
  }
  const screen = await renderInShell(<Probe />, createHosts(createFakeLink(), 'x.y', {}), { width: 40, height: 8 });
  return { ...screen, written: () => written, give: (value) => screen.run(() => given(value)) };
}

/** Ctrl+Shift+Z as a terminal with extended keys sends it. */
const CTRL_SHIFT_Z = '\x1b[27;6;122~';

test('Home and End go to the ends of the line, with Ctrl to those of the text', async () => {
  const screen = await field('one\n  three\nfour', true);
  await screen.press('home');
  await screen.type('X');
  assert.equal(screen.written(), 'one\n  three\nXfour');
  // Home stops at the first character that is not a space, then goes to the start of the line.
  await screen.press('up', 'end', 'home');
  await screen.type('Y');
  assert.equal(screen.written(), 'one\n  Ythree\nXfour');
  await screen.press('home', 'home');
  await screen.type('Z');
  assert.equal(screen.written(), 'one\nZ  Ythree\nXfour');
  await screen.press('end');
  await screen.type('!');
  assert.equal(screen.written(), 'one\nZ  Ythree!\nXfour');
  await screen.press('ctrl+home');
  await screen.type('<');
  await screen.press('ctrl+end');
  await screen.type('>');
  assert.equal(screen.written(), '<one\nZ  Ythree!\nXfour>');
  await screen.destroy();
});

test('with Shift they select, no further than where they go', async () => {
  const screen = await field('one\ntwo words\nlast', true);
  await screen.press('ctrl+home', 'down', 'shift+end');
  await screen.type('2');
  assert.equal(screen.written(), 'one\n2\nlast');
  await screen.press('shift+home');
  await screen.type('two');
  assert.equal(screen.written(), 'one\ntwo\nlast');
  await screen.press('ctrl+shift+end');
  await screen.type('.');
  assert.equal(screen.written(), 'one\ntwo.');
  await screen.press('ctrl+shift+home');
  await screen.type('all');
  assert.equal(screen.written(), 'all');
  await screen.destroy();
});

test('a field of one line goes to its start and its end', async () => {
  const screen = await field('  ab', false);
  await screen.press('home');
  await screen.type('X');
  assert.equal(screen.written(), 'X  ab');
  await screen.press('end');
  await screen.type('Y');
  assert.equal(screen.written(), 'X  abY');
  await screen.press('shift+home');
  await screen.type('new');
  assert.equal(screen.written(), 'new');
  const input = screen.setup.renderer.currentFocusedRenderable;
  assert.ok(input instanceof InputRenderable);
  assert.equal(input.value, 'new');
  await screen.press('ctrl+home', 'shift+end', 'delete');
  assert.equal(screen.written(), '');
  await screen.destroy();
});

test('Ctrl+Z undoes and Ctrl+Y and Ctrl+Shift+Z redo; the byte of Ctrl+- and Ctrl+/ undoes too', async () => {
  for (const multiline of [false, true]) {
    const screen = await field('', multiline);
    await screen.type('ab');
    await screen.press('ctrl+z');
    assert.equal(screen.written(), 'a');
    await screen.press('ctrl+y');
    assert.equal(screen.written(), 'ab');
    // A terminal with no extended keys sends 0x1f for Ctrl+-.
    await screen.press('ctrl+-');
    assert.equal(screen.written(), 'a');
    await screen.press(CTRL_SHIFT_Z);
    assert.equal(screen.written(), 'ab');
    await screen.destroy();
  }
});

test('a text changed from outside leaves the caret at its place', async () => {
  for (const multiline of [false, true]) {
    const screen = await field('', multiline);
    // Filled from nothing: written after.
    await screen.give('first');
    await screen.type(' line');
    assert.equal(screen.written(), 'first line');
    // What came after the caret leaves it there.
    await screen.give('first line, and theirs');
    await screen.type(' MORE');
    assert.equal(screen.written(), 'first line MORE, and theirs');
    // What came before moves it along.
    await screen.give('theirs: first line MORE, and theirs');
    await screen.type('!');
    assert.equal(screen.written(), 'theirs: first line MORE!, and theirs');
    await screen.destroy();
  }
});

test('where Home and End lead', () => {
  const text = 'ab\n  cd\n';
  const line = { end: false, whole: false, smart: true };
  assert.equal(edgeOf(text, 7, line), 5);
  assert.equal(edgeOf(text, 5, line), 3);
  assert.equal(edgeOf(text, 3, line), 5);
  assert.equal(edgeOf(text, 7, { ...line, smart: false }), 3);
  assert.equal(edgeOf(text, 0, line), 0);
  assert.equal(edgeOf(text, 4, { ...line, end: true }), 7);
  assert.equal(edgeOf(text, 8, { ...line, end: true }), 8);
  assert.equal(edgeOf(text, 4, { ...line, whole: true }), 0);
  assert.equal(edgeOf(text, 4, { ...line, whole: true, end: true }), 8);
});

test('where the caret stays in a text made elsewhere', () => {
  assert.equal(keptCursor('', 'abc', 0), 3);
  assert.equal(keptCursor('abc', 'abcdef', 3), 3);
  assert.equal(keptCursor('abc', 'X\nabc', 3), 5);
  assert.equal(keptCursor('abc', 'bazzz', 3), 5);
  // Inside what was changed: as near as it can be.
  assert.equal(keptCursor('a-long-one-z', 'a-z', 8), 2);
});

for (const [name, multiline] of [
  ['many lines', true],
  ['one line', false],
] as const) {
  test(`what is typed or pasted over a selection is one step to undo and to redo, in a field of ${name}`, async () => {
    const screen = await field('abcdef', multiline);
    await screen.press('ctrl+home', 'right', 'right', 'shift+right');
    await screen.type('x');
    assert.equal(screen.written(), 'abxdef');
    await screen.press('ctrl+z');
    assert.equal(screen.written(), 'abcdef');
    await screen.press('ctrl+y');
    assert.equal(screen.written(), 'abxdef');
    // What is typed after it is a step of its own.
    await screen.type('y');
    await screen.press('ctrl+z');
    assert.equal(screen.written(), 'abxdef');
    await screen.press('ctrl+home', 'shift+end');
    await screen.paste('all');
    assert.equal(screen.written(), 'all');
    await screen.press('ctrl+z');
    assert.equal(screen.written(), 'abxdef');
    await screen.destroy();
  });
}

test('a pasted line break alone writes nothing over a selection of a field of one line', async () => {
  const screen = await field('abc', false);
  await screen.press('ctrl+home', 'shift+end');
  await screen.paste('\n');
  assert.equal(screen.written(), 'abc');
  await screen.destroy();
});

test('a field keeps the line ends of its text, says no change of its own and keeps its history', async () => {
  const screen = await field('one\r\ntwo', true);
  assert.equal(screen.written(), 'one\r\ntwo');
  await screen.type('X');
  assert.equal(screen.written(), 'one\r\ntwoX');
  await screen.press('ctrl+z');
  assert.equal(screen.written(), 'one\r\ntwo');
  await screen.give('three\r\nfour');
  assert.match(await screen.frame(), /three[\s\S]*four/);
  assert.equal(screen.written(), 'three\r\nfour');
  await screen.destroy();
});
