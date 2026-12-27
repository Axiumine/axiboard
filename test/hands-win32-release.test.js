// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of hands-win32.test.js.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { fakeWin32 } = require('../testing/fake-win32');
const { Win32Hands } = require(srcPaths.file('src/main/hands/win32-hands'));
const { Performer } = require(srcPaths.file('src/main/hands/performer'));

const NOTES = { 100: { pid: 40, title: 'Notes', at: { x: 0, y: 0, width: 800, height: 600 } } };
const NOTEPAD = { 40: { exe: 'C:\\Windows\\notepad.exe' } };

/** Notepad in front, and hands that touch nothing yet. */
const atNotes = (more = {}) => {
  const windows = fakeWin32({ windows: NOTES, programs: NOTEPAD, front: 100, ...more });
  return { ...windows, hands: new Win32Hands(windows.koffi) };
};

test('what was down before it was pressed once more, which Windows did not take, is still down', () => {
  const told = [];
  const { koffi, world } = atNotes();
  const hands = new Win32Hands(koffi, {
    holds: (held) => {
      told.push(held);
    },
  });
  hands.key('main', true);
  world.desktop = 'Winlogon';
  assert.throws(() => {
    hands.key('main', false);
  }, /did not take it/);
  assert.throws(() => {
    hands.key('main', true);
  }, /did not take it/);
  assert.deepEqual([told.at(-1), hands.isHolding()], [[{ key: 'main' }], true]);
  world.desktop = 'Default';
  hands.touches();
  assert.deepEqual([told.at(-1), [...world.down], hands.isHolding()], [[], [], false]);
});

/** Where nothing comes through, and Windows says that nothing is down: its question for the administrator, the lock of the screen, and a window that runs above the others. */
const CLOSED = [
  ['a question', { desktop: 'Winlogon' }, { desktop: 'Default' }],
  ['the lock', { desktop: null }, { desktop: 'Default' }],
  ['a window above', { front: 200 }, { front: 100 }],
];
const withOneAbove = () => atNotes({ windows: { ...NOTES, 200: { pid: 50 }, 300: { pid: 41, at: { x: 600, y: 400, width: 200, height: 200 } } }, programs: { ...NOTEPAD, 41: { exe: 'C:\\Excel.exe' }, 50: { exe: 'C:\\Taskmgr.exe', level: 0x3000 } } });

test('what cannot go up goes up as soon as it can, where the mouse is by then, and until then nobody says that all is up', () => {
  for (const [name, closed, open] of CLOSED) {
    const { hands, world } = withOneAbove();
    hands.press('left', true, { x: 1, y: 1 });
    hands.key('main', true);
    Object.assign(world, closed);
    for (const up of [
      () => {
        hands.press('left', false, { x: 5, y: 6 });
      },
      () => {
        hands.key('main', false);
      },
    ])
      try {
        up();
      } catch (err) {
        assert.match(err.message, /did not take it/);
      }
    hands.touches();
    assert.deepEqual([hands.letGoOfAll(), [...world.down]], [false, [1, 0xa2]], name);
    Object.assign(world, open, { pointer: { x: 700, y: 500 } });
    world.log.length = 0;
    hands.touches();
    assert.deepEqual([[...world.down], world.pointer], [[], { x: 700, y: 500 }], name);
    assert.deepEqual(world.log, ['ctrl up', 'button 1 up'], 'the mouse is not moved, and a click is no drag to give up');
    hands.touches();
    assert.equal(world.log.length, 2, 'and only once');
    assert.equal(hands.letGoOfAll(), true);
  }
});

/** What was dragged from the notes as the screen was locked, which is open again with this in front. */
function draggedFromNotes(front) {
  const { hands, world } = withOneAbove();
  hands.press('left', true, { x: 1, y: 1 });
  hands.moveTo({ x: 90, y: 90 });
  world.desktop = null;
  assert.throws(() => {
    hands.press('left', false, { x: 1, y: 1 });
  });
  Object.assign(world, { desktop: 'Default', front });
  world.log.length = 0;
  return { hands, world };
}

test('what was dragged when the screen was locked is given up before the button goes, but Escape is for its own window only', () => {
  for (const [front, log] of [
    [100, ['escape down', 'escape up', 'button 1 up']],
    [300, ['button 1 up']],
  ]) {
    const { hands, world } = draggedFromNotes(front);
    hands.touches();
    assert.deepEqual([world.log, [...world.down], hands.isHolding()], [log, [], false], 'the mouse is still over the notes');
    assert.equal(hands.touches(), 0, 'all of it is ours');
  }
});

test('what is dragged does not fall into another window: it is held until its own is there again, or the user clicks', () => {
  const overAnother = () => {
    const dragged = draggedFromNotes(300);
    dragged.world.windows[300] = { ...dragged.world.windows[300], at: { x: 500, y: 0, width: 90, height: 90 } };
    dragged.world.pointer = { x: 510, y: 10 };
    assert.deepEqual([dragged.hands.letGoOfAll(), dragged.hands.touches(), dragged.hands.isHolding(), dragged.world.log], [false, 0, true, []]);
    return dragged;
  };
  const back = overAnother();
  back.world.pointer = { x: 5, y: 5 };
  assert.deepEqual([back.hands.letGoOfAll(), back.world.log], [true, ['button 1 up']]);
  const inFront = overAnother();
  inFront.world.front = 100;
  assert.deepEqual([inFront.hands.letGoOfAll(), inFront.world.log], [true, ['escape down', 'escape up', 'button 1 up']]);
  const clicked = overAnother();
  clicked.world.down.clear();
  assert.deepEqual([clicked.hands.letGoOfAll(), clicked.world.log], [true, []]);
});

test('nor in its time, when nobody knows a place for it', () => {
  const { hands, world } = withOneAbove();
  hands.press('left', true, { x: 1, y: 1 });
  hands.moveTo({ x: 90, y: 90 });
  world.windows[300] = { ...world.windows[300], at: { x: 500, y: 0, width: 90, height: 90 } };
  Object.assign(world, { front: 300, pointer: { x: 510, y: 10 } });
  hands.press('left', false);
  assert.deepEqual([[...world.down], hands.isHolding()], [[1], true]);
  hands.press('left', false, { x: 1, y: 1 });
  assert.deepEqual([[...world.down], hands.isHolding()], [[], false]);
});

test('a button that the user has let go of since is not let go of again: the right one would open a menu', () => {
  const { hands, world } = atNotes();
  hands.press('right', true);
  world.desktop = null;
  assert.equal(hands.letGoOfAll(), false);
  Object.assign(world, { desktop: 'Default', down: new Set() });
  world.log.length = 0;
  assert.deepEqual([hands.letGoOfAll(), world.log], [true, []]);
});

test('where Windows is slow to say that it is up, it is asked again, and what is dragged is given up once', () => {
  const { hands, world, calls } = atNotes();
  const { GetAsyncKeyState } = calls;
  let isSlow = true;
  calls.GetAsyncKeyState = (vk) => (isSlow && vk === 1 ? -0x8000 : GetAsyncKeyState(vk));
  hands.press('left', true, { x: 1, y: 1 });
  hands.moveTo({ x: 9, y: 9 });
  assert.deepEqual([hands.letGoOfAll(), hands.letGoOfAll()], [false, false]);
  isSlow = false;
  assert.equal(hands.letGoOfAll(), true);
  assert.equal(world.log.filter((what) => what === 'escape down').length, 1);
});

test('it can be opened again after a first time that failed, and says what is wrong and not that a type is there twice', () => {
  const { koffi, calls } = fakeWin32();
  const { RegisterRawInputDevices } = calls;
  calls.RegisterRawInputDevices = () => false;
  for (let time = 0; time < 2; time += 1) assert.throws(() => new Win32Hands(koffi), /who touches/);
  calls.RegisterRawInputDevices = RegisterRawInputDevices;
  assert.equal(new Win32Hands(koffi).held(), 'nothing');
});

/** All of an act, with the clock of the test. */
async function perform(hands, act, { pause = () => {}, ending = new AbortController().signal, app = 'notepad' } = {}) {
  const performer = new Performer({
    native: hands,
    pause: async () => {
      pause();
    },
    ours: [1],
    touched: () => {},
  });
  performer.allow({ apps: [app], seconds: 60 });
  return performer.perform(act, { id: '100', app }, ending);
}
const CLICK = { act: 'click', at: { x: 30, y: 40 }, button: 'left', times: 1 };

test('each act is done in the window it is for', async () => {
  const { hands, world } = atNotes();
  assert.deepEqual(await perform(hands, CLICK), { done: true });
  assert.deepEqual(await perform(hands, { act: 'type', text: 'Ciao è 👍' }), { done: true });
  assert.deepEqual(await perform(hands, { act: 'keys', keys: { with: ['main', 'shift'], key: 'z' } }), { done: true });
  assert.deepEqual(await perform(hands, { act: 'scroll', at: { x: 30, y: 40 }, by: 2 }), { done: true });
  assert.deepEqual(await perform(hands, { act: 'drag', from: { x: 30, y: 40 }, to: { x: 300, y: 400 } }), { done: true });
  assert.equal(world.typed, 'Ciao è 👍');
  assert.deepEqual([...world.down], []);
  assert.deepEqual(world.pointer, { x: 300, y: 400 });
});

test('it ends at the first sign of the user, at a question for the administrator and at another window, with nothing down', async () => {
  const other = { 101: { pid: 41, at: NOTES[100].at } };
  for (const [why, happen] of [
    [
      'user',
      ({ happens }) => {
        happens('mouse');
      },
    ],
    [
      'user',
      ({ happens }) => {
        happens('touch');
      },
    ],
    [
      'other',
      ({ world }) => {
        Object.assign(world.windows, other);
      },
    ],
    [
      'other',
      ({ world }) => {
        world.pointer = { x: 0, y: 0 };
      },
    ],
  ]) {
    const made = atNotes({ windows: { ...NOTES }, programs: { ...NOTEPAD, 41: { exe: 'C:\\Excel.exe' } } });
    let paused = 0;
    const done = await perform(
      made.hands,
      { ...CLICK, times: 2 },
      {
        pause: () => {
          paused += 1;
          if (paused === 3) happen(made);
        },
      },
    );
    assert.equal(done.why, why);
    assert.deepEqual([...made.world.down], []);
  }
  const { hands, world } = atNotes();
  world.desktop = null;
  assert.equal((await perform(hands, CLICK)).why, 'other');
  assert.deepEqual(world.log, []);
});

test('a wheel that would turn in another window is another window in the way, and not hands that failed', async () => {
  const { hands, world } = atNotes({ windows: { ...NOTES, 101: { pid: 41 } }, programs: { ...NOTEPAD, 41: { exe: 'C:\\Excel.exe' } }, front: 101 });
  world.routing = 0;
  const done = await perform(hands, { act: 'scroll', at: { x: 30, y: 40 }, by: 1 });
  assert.deepEqual([done.why, done.did, world.log], ['other', 0, ['to 30,40']]);
});

test('in the windows of files a file is dragged and renamed, and nothing is typed in the address', async () => {
  const windows = {
    100: { pid: 45, kind: 'CabinetWClass', at: { x: 0, y: 0, width: 800, height: 600 } },
    101: { in: 100, pid: 45, kind: 'SHELLDLL_DefView', at: { x: 200, y: 100, width: 600, height: 500 } },
    102: { in: 101, pid: 45, kind: 'DirectUIHWND', at: { x: 200, y: 100, width: 600, height: 500 } },
    103: { in: 102, pid: 45, kind: 'Edit' },
    104: { in: 100, pid: 45, kind: 'Address Band Root', at: { x: 0, y: 0, width: 800, height: 40 } },
  };
  const { hands, world } = atNotes({ windows, programs: { 45: { exe: 'C:\\Windows\\explorer.exe' } }, threads: { 45: { focus: 103 } } });
  const done = (act) => perform(hands, act, { app: 'explorer' });
  assert.deepEqual(await done({ act: 'type', text: 'conti' }), { done: true });
  assert.deepEqual(await done({ act: 'drag', from: { x: 300, y: 200 }, to: { x: 500, y: 300 } }), { done: true });
  world.log.length = 0;
  for (const act of [
    { act: 'keys', keys: { with: ['main'], key: 'l' } },
    { ...CLICK, at: { x: 300, y: 20 } },
    { act: 'drag', from: { x: 300, y: 200 }, to: { x: 300, y: 20 } },
  ]) {
    const { why, never } = await done(act);
    assert.deepEqual([why, never], ['never', 'address'], act.act);
  }
  world.threads[45] = { focus: 104 };
  assert.equal((await done({ act: 'type', text: 'cmd' })).never, 'address');
  assert.deepEqual([world.typed, [...world.down]], ['conti', []]);
  assert.ok(!world.log.some((what) => /ctrl|button 1 down.*20/.test(what)));
});
