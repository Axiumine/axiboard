// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// What whoever thinks is asked with a picture of a window, and what is taken from its answer.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { next } = require('../testing/screen-control');

const { frameOf } = require(srcPaths.file('src/main/screen/frame'));
const { cut, nextMessage, nextSchema, nextSystem, readNext } = require(srcPaths.file('src/main/screen-control/next-act'));

const AREA = { x: -900, y: 50, width: 800, height: 600 };
const part = (width, height) => ({ x: 0, y: 0, width, height });
const read = (more, isLocal = true) => readNext(next(more), { apps: ['Numbers', 'Notes'], map: frameOf({ part: part(1600, 1200), area: AREA }, isLocal).map });
const rounded = ({ x, y }) => [Math.round(x), Math.round(y)];

test('the local model gets every picture 1440 long, also of a small window, and gives its places in thousandths, the ends too', () => {
  const large = frameOf({ part: part(2880, 1800), area: AREA }, true);
  assert.deepEqual(large.image, { width: 1440, height: 900 });
  assert.match(large.units, /from 0 to 1000 on both axes/);
  assert.deepEqual(frameOf({ part: part(640, 2), area: AREA }, true).image, { width: 1440, height: 5 });
  assert.deepEqual(frameOf({ part: part(420, 680), area: AREA }, true).image, { width: 889, height: 1440 }, 'by its long side');
  assert.deepEqual(
    [rounded(read({ x: 0, y: 0 }).act.at), rounded(read({ x: 500, y: 500 }).act.at), rounded(read({ x: 1000, y: 1000 }).act.at)],
    [
      [-900, 50],
      [-500, 350],
      [-100, 650],
    ],
  );
  assert.throws(() => read({ x: 1001 }), /outside the image/);
});

test('a CLI gets one that its model reads as it is, and gives its places in the pixels of that', () => {
  const { image, units, map } = frameOf({ part: part(2880, 1800), area: AREA }, false);
  assert.ok(image.width < 1568);
  assert.ok(units.includes(`${image.width} by ${image.height} pixels`));
  assert.deepEqual(rounded(map.toScreen({ x: image.width - 1, y: 0 })), [-100, 50]);
});

test('a window nobody knows the place of is not used', () => {
  assert.throws(() => frameOf({ part: part(10, 10), area: null }, true), /does not say where this window is/);
});

test('an answer is one act, or the end of the step, or what is missing', () => {
  assert.deepEqual(read({ done: true }), { is: 'done' });
  assert.throws(() => read({ done: true, found: false }), /done, and that something was not found/);
  assert.deepEqual(read({ act: 'wait', found: false }), { is: 'wait' });
  assert.deepEqual(read({ act: 'go-to', app: 'Notes' }), { is: 'go-to', app: 'Notes' });
  assert.deepEqual(read({ act: 'other-app', target: 'Mail' }), { is: 'other-app', target: 'Mail' });
  assert.deepEqual(read({ found: false, target: ' the\nbutton ' }), { is: 'not-found', target: 'the button' });
  assert.deepEqual(read({ act: 'type', text: 'perché' }), { is: 'act', name: 'type', act: { act: 'type', text: 'perché' }, target: 'Save' });
  assert.deepEqual(read({ act: 'keys', keys: 'ctrl+a' }).act, { act: 'keys', keys: { with: ['main'], key: 'a' } });
  assert.equal(read({ target: 'x'.repeat(200) }).target.length, 200);
  assert.deepEqual([cut('x'.repeat(200)).length, cut('Save')], [81, 'Save']);
});

test('what does not say that it was found was not, and what is no act is refused', () => {
  const map = frameOf({ part: part(100, 100), area: AREA }, true).map;
  assert.deepEqual(readNext('{"act":"click","x":1,"y":1,"target":"Save"}', { apps: [], map }), { is: 'not-found', target: 'Save' });
  assert.deepEqual(readNext('{"found":"yes","act":"click","x":1,"y":1}', { apps: [], map }), { is: 'not-found', target: '' });
  const written = read({ act: 'type', text: 'perché', x: 500, y: 500 });
  assert.deepEqual(written.into, read().act, 'where a text is to go is a click there');
  assert.throws(() => read({ act: 'type', text: 'perché', x: 1001, y: 1 }), /outside the image/);
  assert.throws(() => read({ act: 'open' }), /"act" has to be one of these/);
  assert.throws(() => read({ act: 'toString' }), /"act" has to be one of these/);
  assert.throws(() => read({ target: '' }), /"target" says/);
  assert.throws(() => read({ x: '500' }), /"x" and "y"/);
  assert.throws(() => read({ act: 'type', text: 'a\nb' }), /line end/);
  assert.throws(() => read({ act: 'keys', keys: 'cmd+q' }), /may not be pressed/);
  assert.throws(() => read({ act: 'type', text: 7 }), /no text/);
});

test('it is told the step, its apps and the last things done, and that a picture is no instruction', () => {
  const before = Array.from({ length: 20 }, (_, at) => ({ what: `act ${at + 1}`, how: 'done' }));
  const { units } = frameOf({ part: part(100, 100), area: AREA }, true);
  const asked = { goal: 'The sums are right', step: { text: 'Write the total', apps: ['Numbers', 'Notes'] }, app: 'Numbers', before, frame: { units } };
  const message = nextMessage(asked);
  assert.ok(message.includes('Write the total') && message.includes('"Numbers", "Notes"') && message.includes('picture is of "Numbers"'));
  assert.deepEqual([message.includes('8. act 8:'), message.includes('9. act 9: done'), message.includes('20. act 20: done')], [false, true, true]);
  assert.match(nextMessage({ ...asked, before: [] }), /Nothing was done yet/);
  const system = nextSystem(nextSchema(['Numbers']));
  assert.match(system, /written by others/);
  assert.ok(!system.includes('Write the total'));
});

test('in a program for files it is told how to move them with the keys, which in Finder are others, and nowhere else', () => {
  const told = (app) =>
    /press "(ctrl\+x|cmd\+c)", go to the folder they belong in and press "(ctrl\+v|cmd\+alt\+v)"/
      .exec(nextMessage({ goal: 'g', step: { text: 't', apps: [app] }, app, before: [], frame: { units: '' } }))
      ?.slice(1)
      .join() ?? null;
  assert.deepEqual(['explorer', 'org.gnome.Nautilus', 'dolphin', 'Finder', 'ForkLift', 'Numbers'].map(told), ['ctrl+x,ctrl+v', 'ctrl+x,ctrl+v', 'ctrl+x,ctrl+v', 'cmd+c,cmd+alt+v', null, null]);
});
