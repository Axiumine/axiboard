// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// What may open a file in a program that shows files always waits for a click,
// whatever the step was marked with: a program nobody approved may start.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { asksAbout, controlled, knowing, next, sayDoIt } = require('../testing/screen-control');
const { windowOf } = require('../testing/screen-fakes');

const { inFilesOf, mayOpen } = require(srcPaths.file('src/main/screen-control/file-managers'));
const { readKeys } = require(srcPaths.file('src/main/hands/keys'));

const ALL = ['deletes', 'moves', 'overwrites', 'publishes'];
const AT = { x: 1, y: 1 };
const click = (times = 1, button = 'left') => ({ act: 'click', at: AT, button, times });
const keys = (said) => ({ act: 'keys', keys: readKeys(said) });
const type = (text) => ({ act: 'type', text });
const FILE = { name: 'Bilancio.xlsx', role: 'cell', isPassword: false };
const FOLDER = { ...FILE, name: 'Open invoices', isFolder: true };
const used = (act, more = {}) => ({ act, target: 'the row', things: [FILE], inFiles: 'files', ...more });

test('the programs that show files are known by their name, whichever system writes it, or by what they say they are for', () => {
  const at = (app, more = {}) => inFilesOf({ id: '1', app, title: '', pid: 1, ...more });
  for (const app of ['Finder', 'explorer', 'Files', 'org.gnome.Nautilus', 'Thunar', 'Nemo-desktop', 'io.elementary.files', 'TOTALCMD64']) assert.equal(at(app), 'files', app);
  assert.equal(at('访达', { program: 'com.apple.finder' }), 'files', 'its name may be in the language of the user');
  assert.equal(at('Some Files', { categories: ['System', 'FileManager'] }), 'files');
  for (const app of ['dolphin', 'org.kde.dolphin', 'pcmanfm-qt']) assert.equal(at(app, { categories: ['FileManager'] }), 'one-click', app);
  for (const app of ['Numbers', 'File Converter', 'notepad', '']) assert.equal(at(app, { categories: ['Office'] }), null, app);
  assert.deepEqual([at('explorer', { files: 'list' }), at('explorer', { files: 'name' }), at('explorer', { isMenu: true }), at('dolphin', { isMenu: true })], ['files', 'name', 'menu', 'menu']);
  // Where any program of Windows opens a file, the menu of one can start it as well.
  assert.deepEqual([at('notepad', { kind: '#32770', isMenu: true }), at('notepad', { kind: '#32770', files: 'list' }), at('notepad', { isMenu: true })], ['menu', null, null]);
});

test('a double click, Enter and the keys that do the same may open a file, and so may a line of a menu that nobody can name', () => {
  for (const act of [click(2), keys('enter'), keys('shift+enter'), keys('space'), keys('cmd+o'), keys('cmd+down'), type(' ')]) {
    assert.equal(mayOpen(used(act)), true, JSON.stringify(act));
    assert.equal(mayOpen(used(act, { things: [null] })), true);
    assert.equal(mayOpen(used(act, { inFiles: null })), false, 'in any other program that is its own affair');
  }
  for (const name of ['Open', 'Apri con', 'Open With Preview', 'Run as administrator', 'Esegui']) {
    assert.equal(mayOpen(used(click(), { things: [{ ...FILE, name }] })), true, name);
    assert.equal(mayOpen(used(click(), { target: name })), true, name);
  }
  assert.deepEqual(
    [null, { ...FILE, name: '' }, { ...FILE, name: 'Rinomina' }].map((thing) => mayOpen(used(click(), { things: [thing], inFiles: 'menu' }))),
    [true, true, false],
  );
  assert.equal(mayOpen(used(type('a'), { inFiles: 'menu' })), true, 'a letter chooses the line that has it');
  assert.equal(mayOpen(used(click(), { inFiles: 'one-click' })), true);
});

test('what only chooses, moves or names a file opens nothing, nor does a folder that surely is one', () => {
  for (const act of [click(), click(1, 'right'), keys('down'), keys('cmd+c'), keys('escape'), type('Bilancio 2026'), { act: 'scroll', at: AT, by: 2 }]) assert.equal(mayOpen(used(act)), false, JSON.stringify(act));
  for (const act of [keys('enter'), click(2), type(' ')]) assert.equal(mayOpen(used(act, { inFiles: 'name', things: [null] })), false);
  for (const act of [click(2), keys('cmd+down'), click()]) assert.equal(mayOpen(used(act, { things: [FOLDER] })), false);
  assert.equal(mayOpen(used(click(), { inFiles: 'one-click', things: [FOLDER] })), false);
});

test('a drag may drop a file on a program, unless it surely ends on a folder; one that chooses letters in a name drops none', () => {
  const drag = { act: 'drag', from: AT, to: AT };
  const onto = (to, more = {}) => mayOpen(used(drag, { things: [FILE, to], ...more }));
  assert.deepEqual([onto(FILE), onto(null), onto(FOLDER)], [true, true, false]);
  assert.equal(mayOpen(used(drag, { things: [FOLDER, FILE] })), true, 'where it ends is what counts');
  assert.deepEqual([onto(FILE, { inFiles: 'name' }), onto(FILE, { inFiles: null })], [false, false]);
});

const inFinder = (answer, more = {}) => {
  const { thing = FILE, does = ALL, ...options } = more;
  const world = knowing({ apps: ['Finder'], does, windows: [windowOf({ app: 'Finder', title: 'Downloads', ...options })], answers: [answer] });
  world.thing = thing;
  return world;
};

test('it waits for a click also in a step that is marked with everything, and is done after it', async () => {
  const world = inFinder(next({ act: 'double-click', target: 'the file' }));
  const { asks, ended } = await asksAbout(world);
  assert.deepEqual([asks?.warns, asks?.may, asks?.isCalled, world.acts()], [['opens'], [], 'Bilancio.xlsx', []]);
  sayDoIt(world);
  assert.equal(await ended, '');
  assert.equal(world.acts().length, 1);
  const enter = await asksAbout(inFinder(next({ act: 'keys', keys: 'enter', target: 'the file' })));
  assert.deepEqual([enter.asks?.warns, enter.asks?.may], [['opens'], []], 'it sends nothing to anybody');
});

test('a step that may move files asks about a drag in a program for files, and not about one to a folder', async () => {
  const drag = next({ act: 'drag', target: 'the file', toX: 600, toY: 600 });
  const to = (thing) => (at) => (at && at.x === ends.x ? thing : FILE);
  let ends = { x: Number.NaN };
  const world = inFinder(drag);
  const { asks, ended } = await asksAbout(world);
  assert.deepEqual([asks?.warns, asks?.may, asks?.seen.length], [['opens'], ['moves'], 2]);
  sayDoIt(world);
  assert.equal(await ended, '');
  ends = world.acts()[0].to;
  const toFolder = inFinder(drag, { thing: to(FOLDER) });
  assert.equal(await toFolder.run(), '');
  assert.equal(toFolder.acts().length, 1);
});

/** Runs as on a Mac. */
function onMac(t) {
  const { platform } = process;
  Object.defineProperty(process, 'platform', { value: 'darwin' });
  t.after(() => {
    Object.defineProperty(process, 'platform', { value: platform });
  });
}
const pressed = (said) => next({ act: 'keys', keys: said, target: 'the files' });

/** Copies and pastes in a program, in a step with these marks: whether the paste asks, and what for. */
async function pastes([copy, paste], { does, app, program }) {
  const world = knowing({ apps: [app], does, windows: [windowOf({ app, title: 'Downloads' })], answers: [copy, paste].map(pressed) });
  Object.assign(world, { program, thing: FILE });
  const { asks, end } = await asksAbout(world);
  if (asks) world.stop();
  return { world, end, may: asks?.may ?? null, did: world.acts().length };
}

test('files that were cut are moved where they are pasted, and in Finder those that were copied, with a key of its own', async (t) => {
  onMac(t);
  const finder = { app: 'Finder', program: 'com.apple.finder' };
  const moving = [
    [['ctrl+x', 'ctrl+v'], { app: 'explorer' }],
    [['cmd+c', 'cmd+alt+v'], finder],
  ];
  for (const [keys, where] of moving) {
    const { may, did } = await pastes(keys, { ...where, does: ['adds'] });
    assert.deepEqual([may, did], [['moves'], 1], keys.join());
    const marked = await pastes(keys, { ...where, does: ['moves'] });
    assert.deepEqual([marked.may, marked.end, marked.did], [null, '', 2], keys.join());
  }
  const copies = await pastes(['cmd+c', 'cmd+v'], { ...finder, does: ['adds'] });
  assert.deepEqual([copies.may, copies.did], [null, 2], 'a copy leaves them where they are');
  const text = await pastes(['ctrl+x', 'ctrl+v'], { app: 'Numbers', does: ['adds'] });
  assert.deepEqual([text.may, text.did], [null, 2], 'and so does a text');
});

test('that key is not pressed in another program of a Mac, and whoever thinks is told', async (t) => {
  onMac(t);
  for (const where of [
    { app: 'Numbers', program: 'com.apple.iWork.Numbers' },
    { app: 'Finder', program: undefined },
  ]) {
    const { world, may, did } = await pastes(['cmd+c', 'cmd+alt+v'], { ...where, does: ALL });
    assert.deepEqual([may, did], [null, 1]);
    assert.match(world.asked[2].user, /not done: these keys may not be pressed in this app/);
  }
});

test('keys that Axiboard itself answers in any program are not pressed, as they are at that moment, and whoever thinks is told', async (t) => {
  onMac(t);
  const moves = (shortcuts, does = ALL) => {
    const world = knowing({ apps: ['Finder'], does, windows: [windowOf({ app: 'Finder', title: 'Downloads' })], answers: ['cmd+c', 'cmd+alt+v'].map(pressed) });
    return Object.assign(world, { program: 'com.apple.finder', thing: FILE, shortcuts });
  };
  const taken = moves(['main+alt+v']);
  assert.equal(await taken.run(), '');
  assert.deepEqual(
    taken.acts().map(({ keys }) => keys.key),
    ['c'],
    'it would open the microphone',
  );
  assert.match(taken.asked[2].user, /not done: these keys are a shortcut of Axiboard itself on this computer, so it never presses them/);
  const other = moves(['main+alt+c']);
  assert.equal(await other.run(), '');
  assert.equal(other.acts().length, 2);
  // Chosen while the user was asked about it: their click is no yes to that.
  const asked = moves([], ['adds']);
  const { ended, asks } = await asksAbout(asked);
  assert.deepEqual(asks?.may, ['moves']);
  asked.shortcuts = ['main+alt+v'];
  sayDoIt(asked);
  assert.equal(await ended, '');
  assert.deepEqual(
    asked.acts().map(({ keys }) => keys.key),
    ['c'],
  );
});

test('to replace what is there, or to put two folders together, is asked about as what deletes', async () => {
  for (const name of ['Replace', 'Sostituisci', 'Sostituisci tutto', 'Merge', 'Unisci']) {
    const world = inFinder(next({ target: 'the button' }), { does: ['moves'], thing: { name, role: 'button', isPassword: false } });
    const { asks } = await asksAbout(world);
    assert.ok(asks?.may.includes('overwrites'), name);
    world.stop();
  }
});

test('a folder that surely is one is just opened, and a single click just chooses', async () => {
  for (const [answer, more] of [
    [next({ act: 'double-click', target: 'the folder' }), { thing: FOLDER }],
    [next({ target: 'the file' }), {}],
  ]) {
    const world = inFinder(answer, more);
    assert.equal(await world.run(), '');
    assert.equal(world.acts().length, 1);
  }
});

test('Enter gives a file its new name with no click where the system is sure of the field, and in no other field', async () => {
  const enter = next({ act: 'keys', keys: 'enter', target: 'the new name' });
  const options = { apps: ['explorer'], windows: [windowOf({ app: 'explorer', title: 'Downloads' })], answers: [enter] };
  const names = controlled(options);
  names.files = 'name';
  assert.equal(await names.run(), '');
  assert.equal(names.acts().length, 1);
  const lists = controlled({ ...options, answers: [enter] });
  lists.files = 'list';
  assert.deepEqual((await asksAbout(lists)).asks?.warns, ['opens']);
  // What is typed there is looked at as in any field.
  const writes = controlled({ ...options, answers: [next({ act: 'type', text: 'Bilancio', target: 'the new name' })] });
  writes.files = 'name';
  assert.deepEqual((await asksAbout(writes)).asks?.warns, []);
});

test('a yes for the field of a name is none for the list that has the keys by then', async () => {
  const world = controlled({ apps: ['explorer'], windows: [windowOf({ app: 'explorer', title: 'Downloads' })], answers: [next({ act: 'type', text: 'Bilancio', target: 'the new name' })] });
  world.files = 'name';
  const { ended } = await asksAbout(world);
  world.files = 'list';
  sayDoIt(world);
  assert.equal(await ended, '');
  assert.deepEqual(world.acts(), []);
  assert.match(world.asked[1].user, /not done: the person said yes to it, but the window had changed by then/);
});
