// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One act of the hands (src/main/hands/performer.ts): what it does, when it must
// not, and that nothing it pressed stays down however it ends.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const srcPaths = require('../testing/paths');
const { fakeHands, NUMBERS } = require('../testing/fake-hands');

const { partsOf, Performer } = require(srcPaths.file('src/main/hands/performer'));

const ON = { id: '7', app: 'Numbers' };
const CLICK = { act: 'click', at: { x: 10, y: 20 }, button: 'left', times: 1 };
const DRAG = { act: 'drag', from: { x: 0, y: 0 }, to: { x: 140, y: 0 } };
const TERMINAL = { id: '9', app: 'xterm', title: '', pid: 50 };
const MAIL = { id: '8', app: 'Mail', title: 'Inbox', pid: 41 };

function performing(t, options) {
  const { world, native, pause } = fakeHands(options);
  t.mock.method(performance, 'now', () => world.now);
  t.mock.method(os, 'uptime', () => world.now / 1000);
  const ending = new AbortController();
  const told = { touched: 0 };
  const performer = new Performer({
    native,
    pause,
    ours: [1],
    touched: () => {
      told.touched += 1;
    },
  });
  performer.allow({ apps: ['Numbers'], seconds: 900 });
  return {
    world,
    native,
    told,
    performer,
    stop: () => {
      ending.abort();
    },
    act: (act, on = ON) => performer.perform(act, on, ending.signal),
  };
}

test('a click goes to its place, and what it presses it lets go of', async (t) => {
  const { world, act } = performing(t);
  assert.deepEqual(await act(CLICK), { done: true });
  assert.deepEqual(world.log.splice(0), ['to 10,20', 'left down', 'left up']);
  await act({ ...CLICK, times: 2 });
  assert.deepEqual(world.log.splice(0), ['to 10,20', 'left down', 'left up', 'left down', 'left up']);
  await act({ ...CLICK, button: 'right' });
  assert.deepEqual(world.log, ['to 10,20', 'right down', 'right up']);
});

test('a drag goes there step by step with the button down, and the wheel turns a notch at a time', async (t) => {
  const { world, act } = performing(t);
  assert.deepEqual(await act(DRAG), { done: true });
  const log = world.log.splice(0);
  assert.deepEqual([log.slice(0, 3), log.slice(-2), log.length], [['to 0,0', 'left down', 'to 10,0'], ['to 140,0', 'left up'], 17]);
  await act({ act: 'scroll', at: { x: 5, y: 5 }, by: -2 });
  await act({ act: 'scroll', at: { x: 5, y: 5 }, by: 1 });
  assert.deepEqual(world.log, ['to 5,5', 'wheel up', 'wheel up', 'to 5,5', 'wheel down']);
});

test('keys are held one over the other, and let go of in the other order', async (t) => {
  const { world, act } = performing(t);
  await act({ act: 'keys', keys: { with: ['main', 'shift'], key: 'z' } });
  assert.deepEqual(world.log, ['main down', 'shift down', 'z down', 'z up', 'shift up', 'main up']);
});

test('a text is typed letter by letter, in parts when there are too many different ones, and a program has time to hear of the new ones', async (t) => {
  const { world, act } = performing(t, { lettersAtOnce: 2 });
  world.onPause = (ms) => {
    world.log.push(ms >= 60 ? 'wait' : 'next');
  };
  assert.deepEqual(await act({ act: 'type', text: 'abac' }), { done: true });
  assert.deepEqual(
    world.log.filter((what) => what !== 'next'),
    ['ready ab', 'wait', '"a"', '"b"', '"a"', 'wait', 'ready c', 'wait', '"c"'],
  );
  world.log.length = 0;
  await act({ act: 'type', text: 'c' });
  assert.deepEqual(
    world.log.filter((what) => what !== 'next'),
    ['"c"'],
    'what is ready needs no wait',
  );
});

test('the parts of a text have no more different letters than that, and none for no text', () => {
  assert.deepEqual(partsOf(Array.from('aabbcad'), 2), [['a', 'a', 'b', 'b'], ['c', 'a'], ['d']]);
  assert.deepEqual(partsOf([], 2), []);
});

test('whose the window is is asked before each thing: another program, or one that is never touched, ends it with nothing pressed', async (t) => {
  const { world, act } = performing(t);
  for (const [under, done] of [
    [MAIL, { done: false, why: 'other', did: 0, app: 'Mail' }],
    [TERMINAL, { done: false, why: 'never', did: 0, app: 'xterm', never: 'commands' }],
    [
      { ...NUMBERS, pid: 1 },
      { done: false, why: 'never', did: 0, app: 'Numbers', never: 'ours' },
    ],
    [null, { done: false, why: 'other', did: 0 }],
    [
      { id: '3', app: '', title: '', pid: null },
      { done: false, why: 'never', did: 0, app: '', never: 'unknown' },
    ],
  ]) {
    world.under = under;
    assert.deepEqual(await act(CLICK), done);
  }
  world.front = TERMINAL;
  assert.equal((await act({ act: 'type', text: 'ls' })).why, 'never');
  assert.equal((await act({ act: 'keys', keys: { with: [], key: 'enter' } })).why, 'never');
  assert.deepEqual(world.log, []);
});

test('a program that comes in front in the middle of a text gets none of it', async (t) => {
  const { world, act } = performing(t);
  world.onDo = (what) => {
    if (what === '"b"') world.front = TERMINAL;
  };
  assert.deepEqual(await act({ act: 'type', text: 'abcd' }), { done: false, why: 'never', did: 2, app: 'xterm', never: 'commands' });
  assert.deepEqual(world.log, ['ready abcd', '"a"', '"b"']);
});

test('another window of the same program is not the one that was meant: a question that comes up in the middle of a text gets none of it', async (t) => {
  const { world, act } = performing(t);
  const question = { ...NUMBERS, id: '12', title: 'Delete it?' };
  world.onDo = (what) => {
    if (what === '"b"') world.front = question;
  };
  assert.deepEqual(await act({ act: 'type', text: 'ab cd' }), { done: false, why: 'other', did: 2, app: 'Numbers' });
  assert.deepEqual(world.log.splice(0), ['ready ab cd', '"a"', '"b"']);
  assert.deepEqual(await act({ act: 'keys', keys: { with: [], key: 'space' } }), { done: false, why: 'other', did: 0, app: 'Numbers' });
  world.onDo = (what) => {
    if (what === 'left up') world.under = question;
  };
  assert.deepEqual(await act({ ...CLICK, times: 2 }), { done: false, why: 'other', did: 1, app: 'Numbers' });
});

test('a menu of that window is a part of it, one of another window is not, and of one that does not tell the program counts', async (t) => {
  const { world, act } = performing(t);
  for (const [menu, isDone] of [
    [{ of: '7' }, true],
    [{ of: '12' }, false],
    [{}, true],
    [{ app: 'Mail' }, false],
    [{ of: '7', app: 'xterm' }, false],
  ]) {
    world.under = { ...NUMBERS, id: '30', isMenu: true, ...menu };
    assert.equal((await act(CLICK)).done, isDone, JSON.stringify(menu));
  }
});

test('it says how far it came: letters, notches of the wheel, a key', async (t) => {
  const { world, act, stop } = performing(t);
  world.onDo = (what) => {
    if (what === 'enter down') world.touches = 1;
  };
  assert.deepEqual(await act({ act: 'keys', keys: { with: ['main'], key: 'enter' } }), { done: false, why: 'user', did: 1 });
  let notches = 0;
  world.onDo = (what) => {
    notches += what === 'wheel down' ? 1 : 0;
    if (notches === 2) stop();
  };
  assert.deepEqual(await act({ act: 'scroll', at: { x: 5, y: 5 }, by: 5 }), { done: false, why: 'stopped', did: 2 });
});

test('a drag that would end on another program goes back to where it began', async (t) => {
  const { world, act } = performing(t);
  world.at = ({ x }) => (x > 50 ? MAIL : NUMBERS);
  assert.deepEqual(await act(DRAG), { done: false, why: 'other', did: 1, app: 'Mail' });
  assert.deepEqual(world.log.slice(-4), ['to 50,0', 'to 0,0', 'left up', 'to 50,0']);
});

test('a drag with no place left to let go of it at is given up with Escape, when that is who would hear it', async (t) => {
  const { world, act } = performing(t);
  for (const [front, isGivenUp] of [
    [NUMBERS, true],
    [{ ...NUMBERS, id: '12', isMenu: true }, true],
    [null, false],
    [{ ...NUMBERS, id: '12' }, false],
    [MAIL, false],
  ]) {
    world.log.length = 0;
    world.at = () => NUMBERS;
    world.onDo = (what) => {
      if (what === 'to 40,0') {
        world.at = () => MAIL;
        world.front = front;
      }
    };
    assert.deepEqual(await act(DRAG), { done: false, why: 'other', did: 1, app: 'Mail' });
    assert.deepEqual(world.log.slice(world.log.indexOf('to 40,0') + 1), [...(isGivenUp ? ['escape down', 'escape up'] : []), 'left up'], String(front?.app));
  }
  world.at = () => NUMBERS;
  world.log.length = 0;
  world.onDo = (what) => {
    if (what === 'left down') world.at = () => MAIL;
  };
  await act(CLICK);
  assert.deepEqual(world.log.slice(-2), ['left down', 'left up'], 'a click drags nothing');
});

test('somebody at the mouse ends it at once: what it drags is dropped where it was taken, and the mouse is theirs again', async (t) => {
  const { world, act, told } = performing(t);
  const take = () => {
    world.onDo = (what) => {
      if (what === 'to 50,0') {
        world.touches = 1;
        world.pointer = { x: 900, y: 900 };
      }
    };
  };
  take();
  assert.deepEqual(await act(DRAG), { done: false, why: 'user', did: 1 });
  assert.deepEqual(world.log.splice(0).slice(-4), ['to 50,0', 'to 0,0', 'left up', 'to 900,900']);
  assert.equal(told.touched, 0, 'the answer says it');
  // Where it was taken another window is now; then nowhere is it that window's any more.
  for (const [isOurs, end] of [
    [({ x }) => x === 50, ['to 50,0', 'left up', 'to 900,900']],
    [() => false, ['escape down', 'escape up', 'left up']],
  ]) {
    t.mock.method(world, 'at', (at) => (world.log.at(-1) === 'to 50,0' && !isOurs(at) ? null : NUMBERS));
    take();
    world.touches = 0;
    assert.equal((await act(DRAG)).why, 'user');
    assert.deepEqual(world.log.splice(0).slice(-3), end);
  }
});

test('what is pressed goes to its place, also when somebody takes the mouse away at that very moment', async (t) => {
  const { native, world, act } = performing(t);
  const { pointer } = native;
  // Once it was asked where the mouse is, it is somewhere else.
  native.pointer = () => {
    const at = pointer();
    if (!world.log.some((what) => /down/.test(what))) {
      world.pointer = { x: 900, y: 900 };
      world.touches = 1;
    }
    return at;
  };
  const taken = { done: false, why: 'user', did: 1 };
  assert.deepEqual(await act({ ...CLICK, at: { x: 10, y: 20 } }), taken);
  assert.deepEqual(world.log.splice(0), ['to 10,20', 'to 10,20', 'left down', 'left up']);
  assert.deepEqual(await act({ act: 'scroll', at: { x: 10, y: 20 }, by: 2 }), taken);
  assert.deepEqual(world.log, ['to 10,20', 'to 10,20', 'wheel down']);
});

test('a click that is cut short is let go of where it went down, and the mouse then is where they have it', async (t) => {
  const { world, act } = performing(t);
  world.onDo = (what) => {
    if (what === 'left down') {
      world.touches = 1;
      world.pointer = { x: 900, y: 900 };
    }
  };
  assert.deepEqual(await act({ ...CLICK, at: { x: 10, y: 20 } }), { done: false, why: 'user', did: 1 });
  assert.deepEqual(world.log, ['to 10,20', 'left down', 'to 10,20', 'left up', 'to 900,900']);
});

test('nothing is pressed where the mouse did not come: past the edge of the display it stops, on something else', async (t) => {
  const { world, act } = performing(t);
  world.edge = 100;
  const far = { x: 140, y: 20 };
  for (const [doing, did] of [
    [{ ...CLICK, at: far }, 0],
    [{ act: 'scroll', at: far, by: 2 }, 0],
    [{ ...DRAG, from: far, to: { x: 0, y: 0 } }, 0],
    [DRAG, 1],
  ]) {
    assert.deepEqual(await act(doing), { done: false, why: 'other', did }, doing.act);
  }
  assert.deepEqual(
    world.log.filter((what) => /wheel/.test(what)),
    [],
  );
  assert.deepEqual(await act({ ...CLICK, at: { x: 100.4, y: 20 } }), { done: true });
  assert.equal((await act({ ...CLICK, at: { x: 101, y: 20 } })).why, 'other', 'nor one pixel beside it');
});

test('what cannot be let go of keeps nothing else down', async (t) => {
  const { native, world, act } = performing(t);
  const { key } = native;
  native.key = (name, down) => {
    if (name === 'a') throw new Error('no such key');
    key(name, down);
  };
  assert.deepEqual(await act({ act: 'keys', keys: { with: ['main', 'shift'], key: 'a' } }), { done: false, why: 'failed', did: 0 });
  assert.deepEqual(world.log, ['main down', 'shift down', 'shift up', 'main up']);
});

test('a button that looks down a moment longer is waited for, and one that somebody holds is theirs', async (t) => {
  const { world, act } = performing(t);
  world.held = 'something';
  world.onPause = () => {
    if (world.now > 5000) world.held = 'nothing';
  };
  assert.deepEqual(await act(CLICK), { done: true });
  world.log.length = 0;
  world.held = 'something';
  world.onPause = () => {};
  assert.deepEqual(await act(CLICK), { done: false, why: 'user', did: 0 });
  assert.deepEqual(world.log, []);
});

test('while something it pressed is down the act is not done, and no other begins', async (t) => {
  const { world, native, act } = performing(t);
  // The system says of the button that it is still down, as while a question of its own is open.
  const { press } = native;
  native.press = (...args) => {
    press(...args);
    world.isHolding = true;
  };
  assert.deepEqual(await act(CLICK), { done: false, why: 'failed', did: 1 });
  assert.ok(world.log.filter((line) => line === 'let go').length > 5, 'it was tried again for a while');
  world.log.length = 0;
  assert.deepEqual(await act(CLICK), { done: false, why: 'failed', did: 0 });
  assert.deepEqual([...new Set(world.log)], ['let go'], 'nothing else was done');
  Object.assign(native, { press });
  world.log.length = 0;
  world.onDo = (what) => {
    if (what === 'let go') world.isHolding = false;
  };
  assert.deepEqual(await act(CLICK), { done: true });
  assert.deepEqual(world.log, ['let go', 'to 10,20', 'left down', 'left up']);
});

test('one that goes up a moment later is up, and why an act ended before counts more than what is down', async (t) => {
  const { world, native, act } = performing(t);
  const { press } = native;
  native.press = (...args) => {
    press(...args);
    world.isHolding = true;
  };
  world.onDo = (what) => {
    if (what === 'let go' && world.now > 100) world.isHolding = false;
  };
  assert.deepEqual(await act(CLICK), { done: true });
  world.onDo = (what) => {
    if (what === 'left down') world.touches = 1;
  };
  assert.deepEqual(await act(CLICK), { done: false, why: 'user', did: 1 });
});

test('Caps Lock would change a text, and nothing else', async (t) => {
  const { world, act } = performing(t);
  world.held = 'caps';
  assert.deepEqual(await act({ act: 'type', text: 'a' }), { done: false, why: 'caps', did: 0 });
  assert.deepEqual(await act(CLICK), { done: true });
});

test('an input method would make another text of what is typed: nothing is, and other acts go on', async (t) => {
  const { world, native, act, stop } = performing(t);
  let isOn = true;
  native.isComposing = async () => isOn;
  assert.deepEqual(await act({ act: 'type', text: 'a' }), { done: false, why: 'composing', did: 0 });
  assert.deepEqual(world.log.splice(0), []);
  assert.deepEqual(await act({ act: 'keys', keys: { with: [], key: 'enter' } }), { done: true });
  isOn = false;
  assert.deepEqual(await act({ act: 'type', text: 'a' }), { done: true });
  // Somebody may stop it while the system is asked.
  native.isComposing = async () => {
    stop();
    return false;
  };
  world.log.splice(0);
  assert.deepEqual(await act({ act: 'type', text: 'a' }), { done: false, why: 'stopped', did: 0 });
  assert.deepEqual(world.log, []);
});

test('a stop ends it before the next thing, and one that came before it began leaves nothing done', async (t) => {
  const { world, act, stop } = performing(t);
  world.onDo = (what) => {
    if (what === '"b"') stop();
  };
  assert.deepEqual(await act({ act: 'type', text: 'abcd' }), { done: false, why: 'stopped', did: 2 });
  assert.deepEqual(world.log.splice(0), ['ready abcd', '"a"', '"b"']);
  assert.deepEqual(await act(CLICK), { done: false, why: 'stopped', did: 0 });
  assert.deepEqual(world.log, []);
});

test('it does nothing without the permit, in another program or after its time, also when that ends in the middle', async (t) => {
  const { world, performer, act } = performing(t);
  performer.allow({ apps: ['Mail'], seconds: 900 });
  assert.deepEqual(await act(CLICK), { done: false, why: 'other', did: 0, app: 'Numbers' });
  performer.allow({ apps: ['Mail', 'Numbers'], seconds: 1 });
  world.onDo = (what) => {
    if (what === 'left down') world.now += 2000;
  };
  assert.deepEqual(await act({ ...CLICK, times: 2 }), { done: false, why: 'stopped', did: 1 });
  assert.deepEqual(world.log.splice(0), ['to 10,20', 'left down', 'left up']);
  performer.allow(null);
  assert.deepEqual(await act(CLICK), { done: false, why: 'stopped', did: 0 });
  assert.deepEqual(world.log, []);
});

test('what the system refuses, or what takes too long, is not done, and nothing stays down', async (t) => {
  const { world, act } = performing(t);
  world.onDo = (what) => {
    if (what === 'shift down') throw new Error('no such key');
  };
  assert.deepEqual(await act({ act: 'keys', keys: { with: ['shift'], key: 'tab' } }), { done: false, why: 'failed', did: 0 });
  assert.deepEqual(world.log.splice(0), ['shift down', 'shift up']);
  world.onDo = (what) => {
    if (what === 'left down') world.now += 31_000;
  };
  assert.deepEqual(await act({ ...CLICK, times: 2 }), { done: false, why: 'failed', did: 1 });
  assert.deepEqual(world.log, ['to 10,20', 'left down', 'left up']);
});

test('it is over once all it did has come through, and whoever touched something meanwhile is told of', async (t) => {
  const { world, act, told, stop } = performing(t);
  world.onDo = (what) => {
    if (what === 'left up') world.late = 3;
  };
  assert.deepEqual(await act(CLICK), { done: true });
  assert.equal(told.touched, 0);
  world.onPause = (ms) => {
    if (ms === 5) world.touches = 1;
  };
  assert.deepEqual(await act(CLICK), { done: true });
  assert.equal(told.touched, 1);
  world.onPause = (ms) => {
    if (ms === 5) stop();
  };
  world.onDo = (what) => {
    if (what === 'left up') world.late = 1000;
  };
  await act(CLICK);
  assert.ok(world.late > 990, 'a stop does not wait for that');
});
