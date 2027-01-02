// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The parts of the interface that draw nothing: the cursor, the diff pieces, the tabs, the places, the keys, the theme.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { listAppThemes } from '@axiboard/shared/app-themes';
import type { ViewDefinition } from '../../src/ui/contract';
import { filterItems, scrollTo, within } from '../../src/ui/cursor';
import { splitDiff } from '../../src/ui/diff-split';
import { nextChoice, valuesOf } from '../../src/ui/form-model';
import { createKeyStore, fitHints, hintsOf, keyLabel } from '../../src/ui/key-store';
import { closePlace, createNavigationHost, keyOf, openPlace, PLACES, renameSession, type Places } from '../../src/ui/navigation';
import { editableText, nameText, outputText, plainText, writtenText } from '../../src/ui/plain-text';
import { createStore } from '../../src/ui/store';
import { tabWindow } from '../../src/ui/tabs';
import { fits, offeredViews, plainTarget, scopeOf, tabsFor, viewsFirst } from '../../src/ui/tabs-model';
import { themeOf } from '../../src/ui/theme';
import { colorOf } from '../../src/ui/tone';

const Nothing = (): null => null;
const view = (id: string, scope: ViewDefinition['scope'], needs?: string): ViewDefinition => ({ id, title: id, scope, component: Nothing, ...(needs ? { needs } : {}) });

test('the cursor stays in the list and the list scrolls as little as it must', () => {
  assert.equal(within(5, 3), 2);
  assert.equal(within(-1, 3), 0);
  assert.equal(within(2, 0), 0);
  assert.equal(scrollTo(0, 12, { height: 10, count: 30 }), 3);
  assert.equal(scrollTo(8, 2, { height: 10, count: 30 }), 2);
  assert.equal(scrollTo(5, 6, { height: 10, count: 30 }), 5);
  assert.equal(scrollTo(25, 29, { height: 10, count: 30 }), 20);
  assert.equal(scrollTo(3, 1, { height: 0, count: 2 }), 1);
});

test('the filter keeps the items with every word, in any case', () => {
  const items = ['Add the tide table', 'Fix the map', 'Table of maps'];
  assert.equal(
    filterItems(items, '  ', (item) => item),
    items,
  );
  assert.deepEqual(
    filterItems(items, 'MAP table', (item) => item),
    ['Table of maps'],
  );
});

test('a diff of several files is one piece for each, named by the file', () => {
  const git = 'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-a\n+b\ndiff --git a/gone b/gone\n--- a/gone\n+++ /dev/null\n@@ -1 +0,0 @@\n-x\ndiff --git a/pic.png b/pic.png\nBinary files differ\n';
  assert.deepEqual(
    splitDiff(git).map((part) => part.path),
    ['a.ts', 'gone', 'pic.png'],
  );
  const plain = '--- a/one\n+++ b/one\n@@ -1 +1 @@\n-1\n+2\n--- /dev/null\n+++ /dev/null\n@@ -1 +1 @@\n-1\n+2\n';
  assert.deepEqual(
    splitDiff(plain).map((part) => part.path),
    ['one', ''],
  );
  assert.deepEqual(splitDiff('  \n'), []);
});

test('the values of a form, and the next of its choices', () => {
  assert.deepEqual(
    valuesOf([
      { id: 'a', label: 'A', kind: 'text', value: 'x' },
      { id: 'b', label: 'B', kind: 'switch', value: true },
    ]),
    { a: 'x', b: true },
  );
  const choices = [
    { id: '1', title: 'one' },
    { id: '2', title: 'two', disabled: true },
    { id: '3', title: 'three' },
  ];
  assert.equal(nextChoice(choices, '1', 1), '3');
  assert.equal(nextChoice(choices, '1', -1), '3');
  assert.equal(nextChoice(choices, 'none', 1), '1');
  assert.equal(nextChoice([], 'kept', 1), 'kept');
});

test('a place that is open comes to the top, and Back stops at the first', () => {
  const first = { viewId: 'a.one', target: {} };
  const second = { viewId: 'b.two', target: { sessionId: 's' } };
  let places: Places = { top: first, under: [] };
  assert.equal(closePlace(places), places);
  places = openPlace(places, second);
  places = openPlace(places, { viewId: 'a.one', target: { focusOn: { file: 'x' } } });
  assert.deepEqual([places.top.viewId, places.under.map((place) => place.viewId)], ['a.one', ['b.two']]);
  assert.equal(closePlace(places).top, second);
  for (let at = 0; at < PLACES + 5; at += 1) places = openPlace(places, { viewId: 'a.one', target: { sessionId: `n${at}` } });
  assert.equal(places.under.length, PLACES - 1);
});

test('a session that changes its id keeps its places', () => {
  const places: Places = { top: { viewId: 'a.one', target: { sessionId: 'new' } }, under: [{ viewId: 'b.two', target: {} }] };
  assert.equal(renameSession(places, 'other', 'x'), places);
  const renamed = renameSession(places, 'new', 'real');
  assert.equal(renamed.top.target.sessionId, 'real');
  assert.equal(renamed.under[0], places.under[0]);
  const host = createNavigationHost({ viewId: 'a.one', target: {} });
  host.navigation.open('b.two', { projectId: 'p' });
  assert.equal(host.places.get().top.viewId, 'b.two');
  assert.equal(host.places.get().top.fromView, true);
  // Opened again with something to show first, a view is still there the way it was.
  host.jump('b.two', { projectId: 'p' });
  assert.equal(host.places.get().top.fromView, true);
  host.jump('c.three', {});
  assert.equal(host.places.get().top.fromView, undefined);
  host.navigation.open('c.three', {});
  assert.equal(host.places.get().top.fromView, undefined);
  host.navigation.close();
  host.navigation.close();
  assert.equal(host.places.get().top.viewId, 'a.one');
});

test('a view that follows another target stays as it is drawn, and leaves no place behind', () => {
  const host = createNavigationHost({ viewId: 'a.one', target: { sessionId: 's1', projectId: 'p' } });
  const drawn = keyOf(host.places.get().top);
  host.navigation.follow({ sessionId: 's2' });
  host.navigation.follow({ sessionId: 's3' });
  const { top, under } = host.places.get();
  assert.deepEqual([top.target, under.length, keyOf(top)], [{ sessionId: 's3' }, 0, drawn]);
});

test('a store tells its listeners of each change, and only of a change', () => {
  const store = createStore(1);
  const heard: number[] = [];
  const stop = store.subscribe(() => heard.push(store.get()));
  store.set((was) => was);
  store.set((was) => was + 1);
  stop();
  store.set((was) => was + 1);
  assert.deepEqual(heard, [2]);
});

test('the hints of the status line join the keys of one label', () => {
  const run = (): undefined => undefined;
  const keys = createKeyStore();
  const takeBack = keys.showKeys([
    { key: 'up', label: 'move', run },
    { key: 'down', label: 'move', run },
    { key: 'down', label: 'move', run },
    { key: 'k', run },
  ]);
  keys.showKeys([
    { key: 'y', label: 'yes', run },
    { key: 'j', label: 'yes', run },
    { key: 'ctrl+return', label: 'send', run },
  ]);
  assert.deepEqual(hintsOf(keys.shown.get()), [
    { keys: '↑↓', label: 'move' },
    { keys: 'yj', label: 'yes' },
    { keys: 'ctrl+enter', label: 'send' },
  ]);
  takeBack();
  assert.equal(keys.shown.get().length, 1);
  assert.equal(keyLabel('escape'), 'esc');
});

test('the status line shows only the hints that fit whole', () => {
  const hints = [
    { keys: '↑↓', label: 'move' },
    { keys: 'enter', label: 'open' },
    { keys: 'p', label: 'port' },
  ];
  assert.equal(fitHints(hints, 100).length, 3);
  assert.deepEqual(
    fitHints(hints, 25).map((hint) => hint.keys),
    ['↑↓', 'enter', '…'],
  );
  assert.deepEqual(
    fitHints(hints, 5).map((hint) => hint.keys),
    ['…'],
  );
});

test('the tabs that show are the active one and those around it', () => {
  assert.deepEqual(tabWindow([10, 10, 10, 10], 0, 25), { from: 0, to: 1 });
  assert.deepEqual(tabWindow([10, 10, 10, 10], 3, 25), { from: 2, to: 3 });
  assert.deepEqual(tabWindow([10, 10], 1, 100), { from: 0, to: 1 });
  assert.deepEqual(tabWindow([], 0, 10), { from: 0, to: 0 });
});

test('the tabs are those of where the interface is, and only of views the engine can serve', () => {
  const views = [view('s.one', 'session'), view('p.one', 'project'), view('a.one', 'app'), view('a.two', 'app', 'get-projects'), view('a.three', 'app', 'no-such-method')];
  const offered = offeredViews(views, (method) => method !== 'get-projects');
  assert.deepEqual(
    offered.map((one) => one.id),
    ['s.one', 'p.one', 'a.one'],
  );
  assert.equal(offeredViews(views, () => true).length, 4);
  const ids = (viewId: string, target: object): string[] => tabsFor(offered, viewId, target).map((one) => one.id);
  assert.deepEqual(ids('a.one', { sessionId: 's', projectId: 'p' }), ['a.one']);
  assert.deepEqual(ids('', {}), ['a.one']);
  assert.deepEqual(ids('s.one', { sessionId: 's', projectId: 'p' }), ['s.one', 'p.one']);
  assert.deepEqual(ids('s.one', { sessionId: 's' }), ['s.one']);
  assert.deepEqual(ids('p.one', { projectId: 'p' }), ['p.one']);
  assert.equal(viewsFirst(offered), 'a.one');
  assert.equal(viewsFirst([]), '');
  assert.deepEqual([fits('session', {}), fits('session', { sessionId: 's' }), fits('app', {}), fits('project', {}), fits('project', { projectId: 'p' })], [false, true, true, false, true]);
  assert.deepEqual(plainTarget({ projectId: 'p', folder: '/f', sessionId: 's', focusOn: { a: 'b' } }), { projectId: 'p', folder: '/f', sessionId: 's' });
  assert.deepEqual(plainTarget({}), {});
  assert.deepEqual([scopeOf({ sessionId: 's' }), scopeOf({ projectId: 'p' }), scopeOf({})], ['session', 'project', 'app']);
});

test('the text of a program loses what would change the screen, and is left as a terminal would leave it', () => {
  const said = '\x1b[31mred\x1b[0m\r\nten%\r100%\x07\tend\x00';
  assert.equal(outputText(said), 'red\n100%\tend');
  assert.equal(writtenText(said), 'red\n100%\tend');
  // The joiner of an emoji stays in what is copied, and is not drawn.
  assert.equal(writtenText('a \u{1F468}\u200D\u{1F469}'), 'a \u{1F468}\u200D\u{1F469}');
  assert.equal(outputText('a \u{1F468}\u200D\u{1F469}'), 'a \u{1F468}\u{1F469}');
});

test('a carriage return in what others wrote hides nothing of it, as no other control character does', () => {
  const title = 'harmless-start\rOVERWRITTEN\b\x07 end\r';
  const whole = 'harmless-startOVERWRITTEN end';
  assert.deepEqual([plainText(title), editableText(title), nameText(title)], [whole, whole, whole]);
  assert.equal(plainText('one\r\ntwo'), 'one\ntwo');
  assert.equal(nameText('one\r\ntwo'), 'one two');
});

test('the theme is the one of the setting, light on a light terminal, and every theme of the app can be drawn', () => {
  assert.equal(themeOf(undefined).id, 'axiboard');
  assert.equal(themeOf('no-such-theme').dark, true);
  assert.equal(themeOf('axiboard', 'light').id, 'light-modern');
  for (const { id } of listAppThemes()) {
    const theme = themeOf(id);
    assert.equal(theme.id, id);
    assert.equal(theme, themeOf(id));
    assert.equal(theme.terminal.palette.length, 16);
    for (const color of [theme.background, theme.surface, theme.raised, theme.text, theme.muted, theme.accent, theme.border, theme.selected, theme.danger, theme.addedBg]) assert.match(color, /^#[0-9a-f]{6}$/i, `${id}: ${color}`);
  }
  assert.equal(colorOf(themeOf(undefined), 'danger'), themeOf(undefined).danger);
  assert.equal(colorOf(themeOf(undefined), undefined), themeOf(undefined).text);
});
