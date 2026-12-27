// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The hands on X11 (src/main/hands/x11-hands.ts), over a server that is made up:
// what they do, whose they say a window is, and that somebody else is told apart.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const v8 = require('node:v8');
const srcPaths = require('../testing/paths');
const { fakeX11Hands, OPCODE } = require('../testing/fake-x11-hands');

const { X11Hands } = require(srcPaths.file('src/main/hands/x11-hands'));

v8.setFlagsFromString('--expose-gc');

const TYPES = { keyDown: 13, buttonUp: 16, motion: 17, touch: 22 };
const typing = (hands, text) => {
  const isNew = hands.ready(new Set(text));
  for (const letter of text) hands.letter(letter);
  return isNew;
};

test('the mouse goes to a pixel, its buttons go down and up, and the wheel turns by its own', () => {
  const { koffi, world } = fakeX11Hands();
  const hands = new X11Hands(koffi);
  hands.moveTo({ x: 10.4, y: 20.6 });
  hands.press('left', true);
  hands.press('left', false);
  hands.press('right', true);
  hands.turn(true);
  hands.turn(false);
  assert.deepEqual(world.log, ['to 10,21', 'button 1 down', 'button 1 up', 'button 3 down', 'button 5 down', 'button 5 up', 'button 4 down', 'button 4 up']);
});

test('a key is known by its name, a modifier too, and one the keyboard has not is an error', () => {
  const { koffi, world } = fakeX11Hands();
  const hands = new X11Hands(koffi);
  hands.key('main', true);
  hands.key('b', true);
  hands.key('enter', false);
  assert.deepEqual(world.log, ['Control_L down', 'b down', 'Return up']);
  assert.throws(() => {
    hands.key('pagedown', true);
  }, /no key for pagedown/);
});

test('the letter of a shortcut is looked for in the layout in use, and none is pressed when that one has it not', () => {
  const { koffi, world, choose } = fakeX11Hands();
  const hands = new X11Hands(koffi);
  choose({ 9: 'aAqQ', 15: 'qQaA', 10: 'bBbB' });
  world.mask = 1 << 13;
  hands.key('main', true);
  hands.key('a', true);
  // The user changes layout before it is let go of: it is still the key that went down.
  world.mask = 0;
  hands.key('a', false);
  hands.key('main', false);
  assert.deepEqual(world.log.splice(0), ['Control_L down', 'a down', 'q up', 'Control_L up']);
  // A layout with other Latin letters, but not this one.
  choose({ 9: 'aAyY', 10: 'bBxX', 15: 'qQèÈ' });
  world.mask = 1 << 13;
  assert.throws(() => {
    hands.key('a', true);
  }, /no key for a/);
  hands.ready(new Set('a'));
  assert.throws(
    () => {
      hands.key('a', true);
    },
    /no key for a/,
    'nor with one that is lent to it',
  );
  // Of a third layout X11 tells nothing here.
  world.mask = 2 << 13;
  assert.throws(() => {
    hands.key('b', true);
  }, /no key for b/);
  world.log.length = 0;
  hands.key('enter', true);
  assert.deepEqual(world.log, ['Return down']);
});

test('in a layout without Latin letters a shortcut is that of the first that has them, where every program agrees which key that is', () => {
  // By their numbers: 38 is A and 24 Q on a keyboard of the United States, by which some programs go here.
  const { koffi, world, choose } = fakeX11Hands({ keyboard: { 24: 'qQйЙ', 38: 'aAфФ', 54: 'cCсС' } });
  const hands = new X11Hands(koffi);
  world.mask = 1 << 13;
  hands.key('c', true);
  hands.key('a', true);
  hands.key('enter', true);
  assert.deepEqual(world.log.splice(0), ['Return down']);
  assert.equal(world.typed, 'сф');
  choose({ 24: 'aAйЙ', 38: 'qQфФ' });
  assert.throws(() => {
    hands.key('a', true);
  }, /no key for a/);
  for (const none of ['z', 'è'])
    assert.throws(
      () => {
        hands.key(none, true);
      },
      { message: `This keyboard has no key for ${none}` },
    );
  choose({ 24: 'йЙйЙ', 38: 'фФфФ', 54: 'сСсС' });
  assert.throws(() => {
    hands.key('c', true);
  }, /no key for c/);
});

test('a button and the wheel go with their place, with nothing asked of X11 in between', () => {
  const { koffi, world } = fakeX11Hands();
  const hands = new X11Hands(koffi);
  hands.press('left', true, { x: 10.4, y: 20 });
  hands.turn(true, { x: 11, y: 21 });
  assert.deepEqual(world.log, ['to 10,20', 'button 1 down', 'to 11,21', 'button 5 down', 'button 5 up']);
  assert.deepEqual(world.asks, [0, 2]);
});

test('the left button is the one that the programs are told is the left one', () => {
  const { koffi, world } = fakeX11Hands({ buttons: [3, 2, 1, 5, 4] });
  const hands = new X11Hands(koffi);
  hands.press('left', true);
  hands.press('right', true);
  hands.turn(true);
  assert.deepEqual(world.log.splice(0), ['button 3 down', 'button 1 down', 'button 4 down', 'button 4 up']);
  world.buttons = [2];
  assert.throws(() => {
    hands.press('left', true);
  }, /no such button/);
});

test('it says that it holds something until that is up, also a button that the mouse has no more', () => {
  const { koffi, world } = fakeX11Hands();
  const hands = new X11Hands(koffi);
  assert.equal(hands.isHolding(), false);
  hands.key('main', true);
  assert.equal(hands.isHolding(), true);
  hands.key('main', false);
  assert.equal(hands.isHolding(), false);
  hands.press('right', true);
  world.buttons = [1];
  hands.letGoOfAll();
  assert.equal(hands.isHolding(), true);
  world.buttons = [1, 2, 3];
  hands.letGoOfAll();
  assert.equal(hands.isHolding(), false);
});

test('it tells where the mouse is', () => {
  const { koffi, world } = fakeX11Hands();
  const hands = new X11Hands(koffi);
  world.pointer = { x: 1599, y: 20 };
  assert.deepEqual(hands.pointer(), { x: 1599, y: 20 });
});

test('a letter goes with the key that writes it, with Shift where it takes that, and only the others are lent one', () => {
  const { koffi, world } = fakeX11Hands();
  const hands = new X11Hands(koffi);
  assert.equal(hands.lettersAtOnce, 4);
  assert.equal(typing(hands, 'aAb B1'), false);
  assert.equal(typing(hands, 'a€é'), true);
  assert.equal(world.typed, 'aAb B1a€é');
  assert.deepEqual(
    world.log.filter((what) => what.startsWith('key')),
    ['key 8 €'],
  );
  assert.equal(typing(hands, '€'), false, 'what was lent stays so');
});

test('in another layout the same keys write other letters', () => {
  const { koffi, world } = fakeX11Hands();
  const hands = new X11Hands(koffi);
  world.mask = 1 << 13;
  typing(hands, 'aè<>È');
  assert.equal(world.typed, 'aè<>È');
  assert.deepEqual(
    world.log.filter((what) => what.startsWith('key')),
    [],
  );
  // Of a third one X11 tells nothing here, so each letter is lent a key.
  world.mask = 2 << 13;
  assert.equal(typing(hands, 'a'), true);
});

test('with more letters than free keys the one lent longest ago gives its own, and with none there is an error', () => {
  const { koffi, world } = fakeX11Hands();
  const hands = new X11Hands(koffi);
  typing(hands, 'αβγδ');
  typing(hands, 'βε');
  typing(hands, 'ζ');
  assert.equal(world.typed, 'αβγδβεζ');
  assert.deepEqual(world.log.filter((what) => what.startsWith('key')).slice(4), ['key 8 ε', 'key 12 ζ']);
  assert.throws(() => {
    hands.ready(new Set('ηθικλ'));
  }, /no key to lend/);
  assert.throws(() => {
    hands.letter('ω');
  }, /no key to lend/);
});

test('when the user changes keyboard what was lent is lent again, and a key that is no longer free is left alone', () => {
  const { koffi, world, choose } = fakeX11Hands();
  const hands = new X11Hands(koffi);
  typing(hands, 'αβ');
  choose({ 8: '', 12: 'zZzZ', 13: 'yYyY' });
  assert.equal(typing(hands, 'αβ'), true);
  assert.equal(world.typed, 'αβαβ');
  assert.deepEqual(
    world.log
      .filter((what) => what.startsWith('key'))
      .slice(2)
      .map((what) => what.split(' ')[1])
      .toSorted(),
    ['16', '8'],
  );
});

test('at the end all is let go of, each thing by itself, and each key that was lent is free again', () => {
  const { koffi, world } = fakeX11Hands();
  const hands = new X11Hands(koffi);
  typing(hands, 'α');
  hands.key('enter', true);
  world.log.length = 0;
  hands.letGoOfAll();
  assert.deepEqual(world.log.splice(0), ['button 1 up', 'button 3 up', 'Return up', 'Shift_L up', 'Control_L up', 'Alt_L up', 'key 8 free']);
  world.buttons = [2, 1];
  hands.letGoOfAll();
  assert.deepEqual(world.log, ['button 2 up', 'Shift_L up', 'Control_L up', 'Alt_L up'], 'without a right button the rest is let go of as well');
});

test('it is told of the keys it lends before they are, and of those that hands which are gone had it takes back only what is still so', () => {
  const { koffi, world, choose } = fakeX11Hands();
  const told = [];
  const hands = new X11Hands(koffi, {
    lends: (lent) => {
      told.push([world.log.length, ...lent.map(({ code, letter }) => `${code} ${letter}`)]);
    },
  });
  typing(hands, 'αa');
  typing(hands, 'β');
  assert.deepEqual(told, [
    [0, '8 α'],
    [1, '8 α', '12 β'],
  ]);
  const next = new X11Hands(koffi);
  // The user chose another keyboard meanwhile, where one of them is a key.
  choose({ 8: 'qQqQ', 13: 'γγγγ' });
  world.log.length = 0;
  next.letGoOfAll([
    { code: 8, letter: 'α' },
    { code: 12, letter: 'α' },
    { code: 12, letter: 'β' },
    { code: 13, letter: 'δ' },
    { code: 99, letter: 'α' },
  ]);
  assert.deepEqual(
    world.log.filter((what) => what.startsWith('key')),
    ['key 12 free'],
  );
  hands.letGoOfAll();
  assert.deepEqual(
    world.log.filter((what) => what.startsWith('key')),
    ['key 12 free'],
    'nor are its own, when they are a key of the user now',
  );
});

test('what it does itself is not somebody else at the mouse, and all the rest is', () => {
  const { koffi, world, happens } = fakeX11Hands();
  const hands = new X11Hands(koffi);
  hands.moveTo({ x: 1, y: 1 });
  hands.press('left', true);
  typing(hands, 'aA');
  assert.equal(hands.touches(), 0);
  hands.moveTo({ x: 2, y: 2 });
  happens(TYPES.motion);
  assert.equal(hands.touches(), 1);
  for (const type of Object.values(TYPES)) happens(type);
  assert.equal(hands.touches(), 4);
  // Of another part of the server, or an event that tells of nobody.
  world.queue.push({ kind: 34, opcode: OPCODE, type: 17 }, { kind: 35, opcode: 1, type: 17 }, { kind: 35, opcode: OPCODE, type: 11 });
  assert.equal(hands.touches(), 0);
  const { mask } = world.masks;
  assert.deepEqual(
    [13, 14, 15, 16, 17, 22, 18].map((type) => (mask[type >> 3] >> (type & 7)) & 1),
    [1, 1, 1, 1, 1, 1, 0],
  );
});
