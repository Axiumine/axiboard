// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Speaking to the program that sees the screen of a Mac: the messages
// (src/main/screen/mac-frames.ts), and the program as the app keeps it
// (src/main/screen/mac-program.ts). test/screen-mac-program.test.js has the real one.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const srcPaths = require('../testing/paths');
const { fakeMacProgram, frameOf } = require('../testing/fake-mac-program');

const { FrameReader, frameFor, MOST_BODY, MOST_HEAD } = require(srcPaths.file('src/main/screen/mac-frames'));
const { ANSWER_MS, END_MS, HELD, HELLO_MS, MacProgram, foundProgram, startProgram, whyOf } = require(srcPaths.file('src/main/screen/mac-program'));

const why = (expected) => (err) => {
  assert.equal(whyOf(err), expected);
  return true;
};
const settled = () =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

test('an answer is read whole, however it is cut on its way', () => {
  const body = Buffer.from([1, 2, 3, 4, 5]);
  const sent = Buffer.concat([frameOf({ id: 1 }), frameOf({ id: 2 }, body), frameOf({ id: 3 })]);
  for (const size of [1, 3, 9, sent.length]) {
    const reader = new FrameReader();
    const read = [];
    for (let at = 0; at < sent.length; at += size) read.push(...reader.read(sent.subarray(at, at + size)));
    assert.deepEqual(
      read.map(({ head }) => JSON.parse(head.toString())),
      [{ id: 1 }, { id: 2 }, { id: 3 }],
      String(size),
    );
    assert.deepEqual(
      read.map(({ body: bytes }) => [...bytes]),
      [[], [...body], []],
    );
  }
});

test('a command goes as the program reads it, and an answer larger than any picture is not waited for', () => {
  assert.deepEqual(frameFor({ id: 1, do: 'windows' }), frameOf({ id: 1, do: 'windows' }));
  for (const [head, body] of [
    [MOST_HEAD + 1, 0],
    [2, MOST_BODY + 1],
  ]) {
    const lengths = Buffer.alloc(8);
    lengths.writeUInt32BE(head, 0);
    lengths.writeUInt32BE(body, 4);
    assert.throws(() => new FrameReader().read(lengths), /too long/);
  }
});

test('the program starts at the first question, greets once, and stays', async () => {
  const mac = fakeMacProgram(({ do: asked }) => (asked === 'look' ? { width: 1, body: Buffer.from('dots') } : {}));
  const program = new MacProgram({ start: mac.start, stopped: () => {}, touched: () => {}, isDebugged: () => false });
  assert.equal(mac.started.length, 0);
  const { fields, body } = await program.ask({ do: 'look', window: '7' });
  assert.deepEqual([fields.width, body.toString()], [1, 'dots']);
  await program.ask({ do: 'windows' });
  assert.deepEqual(mac.asked, [
    { id: 1, do: 'hello', version: 1 },
    { id: 2, do: 'look', window: '7' },
    { id: 3, do: 'windows' },
  ]);
  assert.equal(mac.started.length, 1);
});

test('what it does not do comes with its reason', async () => {
  const mac = fakeMacProgram(({ do: asked }) => (asked === 'hello' ? {} : { why: 'private' }));
  const program = new MacProgram({ start: mac.start, stopped: () => {}, touched: () => {}, isDebugged: () => false });
  await assert.rejects(program.ask({ do: 'windows' }), why('private'));
  mac.answer = () => ({ ok: false });
  await assert.rejects(program.ask({ do: 'windows' }), why('failed'));
  assert.equal(whyOf(new Error('another')), 'failed');
});

test('one of another version is not used', async () => {
  const mac = fakeMacProgram(() => ({ why: 'version' }));
  const program = new MacProgram({ start: mac.start, stopped: () => {}, touched: () => {}, isDebugged: () => false });
  await assert.rejects(program.ask({ do: 'windows' }), why('version'));
  assert.equal(mac.started[0].isKilled, true);
});

test('one that ends, cannot start, or says what is no answer fails what was asked, and the next question starts another', async () => {
  const mac = fakeMacProgram(({ do: asked }) => (asked === 'hello' ? {} : null));
  const program = new MacProgram({ start: mac.start, stopped: () => {}, touched: () => {}, isDebugged: () => false });
  const ends = [(child) => child.emit('exit', 4), (child) => child.emit('error', new Error('ENOENT')), (child) => child.stdout.emit('data', Buffer.alloc(8, 0xff)), (child) => child.say(['not an answer'])];
  for (const [i, end] of ends.entries()) {
    const asked = program.ask({ do: 'windows' });
    await settled();
    // Writing to one that has just ended fails too, and says nothing new.
    mac.started[i].stdin.emit('error', new Error('EPIPE'));
    end(mac.started[i]);
    await assert.rejects(asked, why('failed'));
  }
  assert.equal(mac.started.length, ends.length);
  // What one that was left still says is for nobody.
  mac.started[0].say({ id: 0, ok: true, event: 'stopped' });
  mac.started[0].emit('exit', 0);
});

test('one that does not answer in time is ended', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const mac = fakeMacProgram(() => null);
  const program = new MacProgram({ start: mac.start, stopped: () => {}, touched: () => {}, isDebugged: () => false });
  for (const [answer, wait] of [
    [() => null, HELLO_MS],
    [({ do: asked }) => (asked === 'hello' ? {} : null), ANSWER_MS],
  ]) {
    mac.answer = answer;
    const failed = assert.rejects(program.ask({ do: 'windows' }), why('failed'));
    await settled();
    t.mock.timers.tick(wait - 1);
    assert.equal(mac.started.at(-1).isKilled, false);
    t.mock.timers.tick(1);
    assert.equal(mac.started.at(-1).isKilled, true);
    await failed;
  }
  // The user takes their time over a password.
  const slow = program.ask({ do: 'unlock', code: '417' }, 5 * ANSWER_MS);
  await settled();
  t.mock.timers.tick(4 * ANSWER_MS);
  mac.started.at(-1).say({ id: 2, ok: true });
  await slow;
});

test('a question of the system that nobody answers in its time is a no, and ends with the program', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const mac = fakeMacProgram(({ do: asked }) => (asked === 'unlock' ? null : {}));
  const program = new MacProgram({ start: mac.start, stopped: () => {}, touched: () => {}, isDebugged: () => false });
  const unlocked = assert.rejects(program.ask({ do: 'unlock', code: '417' }, 5 * ANSWER_MS), why('not-unlocked'));
  await settled();
  const other = assert.rejects(program.ask({ do: 'windows' }), why('failed'));
  t.mock.timers.tick(5 * ANSWER_MS);
  await Promise.all([unlocked, other]);
  assert.equal(mac.started[0].isKilled, true);
});

test('while the user unlocks it the others wait their turn, and their time starts after', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const mac = fakeMacProgram(({ do: asked }) => (asked === 'unlock' ? null : {}));
  const program = new MacProgram({ start: mac.start, stopped: () => {}, touched: () => {}, isDebugged: () => false });
  const unlocked = program.ask({ do: 'unlock', code: '417' }, 5 * ANSWER_MS);
  await settled();
  const [other, again] = [program.ask({ do: 'windows' }), program.ask({ do: 'unlock', code: '902' }, 5 * ANSWER_MS)];
  await settled();
  t.mock.timers.tick(2 * ANSWER_MS);
  assert.equal(mac.started[0].isKilled, false);
  assert.deepEqual(
    mac.asked.map((command) => command.do),
    ['hello', 'unlock'],
  );
  assert.equal(program.isUnlocked, false);
  // A stop does not wait.
  program.stop();
  assert.equal(mac.asked.at(-1).do, 'stop');
  mac.answer = () => ({});
  mac.started[0].say({ id: 2, ok: true });
  await Promise.all([unlocked, other, again]);
  assert.deepEqual(
    mac.asked
      .slice(3)
      .map((command) => command.do)
      .sort(),
    ['unlock', 'windows'],
  );
  assert.equal(program.isUnlocked, true);
});

test('what waited for one that ends meanwhile fails with it', async () => {
  const mac = fakeMacProgram(({ do: asked }) => (asked === 'unlock' ? null : {}));
  const program = new MacProgram({ start: mac.start, stopped: () => {}, touched: () => {}, isDebugged: () => false });
  const waiting = [program.ask({ do: 'unlock', code: '417' }), program.ask({ do: 'windows' })].map((asked) => assert.rejects(asked, why('failed')));
  await settled();
  mac.started[0].emit('exit', 0);
  await Promise.all(waiting);
  assert.equal(program.isUnlocked, false);
});

test('a no, a lock and an end all leave it locked', async () => {
  const mac = fakeMacProgram();
  const program = new MacProgram({ start: mac.start, stopped: () => {}, touched: () => {}, isDebugged: () => false });
  const unlock = () => program.ask({ do: 'unlock', code: '417' });
  assert.equal(program.isUnlocked, false);
  mac.answer = ({ do: asked }) => (asked === 'unlock' ? { why: 'not-unlocked' } : {});
  await assert.rejects(unlock(), why('not-unlocked'));
  assert.equal(program.isUnlocked, false);
  mac.answer = () => ({});
  await unlock();
  assert.equal(program.isUnlocked, true);
  mac.started[0].say({ id: 0, ok: true, event: 'stopped' });
  assert.equal(program.isUnlocked, false);
  await unlock();
  program.leave();
  assert.equal(program.isUnlocked, false);
});

test('the user ending it, or the lock of the screen, is told to the app', async () => {
  let stopped = 0;
  const mac = fakeMacProgram();
  const program = new MacProgram({
    start: mac.start,
    stopped: () => {
      stopped += 1;
    },
    touched: () => {},
    isDebugged: () => false,
  });
  await program.ask({ do: 'windows' });
  mac.started[0].say({ id: 0, ok: true, event: 'stopped' });
  mac.started[0].say({ id: 99, ok: true });
  assert.equal(stopped, 1);
});

test('a stop is for one that runs, and leaving it ends it', async () => {
  const mac = fakeMacProgram(({ do: asked }) => (asked === 'stop' ? { why: 'failed' } : {}));
  const program = new MacProgram({ start: mac.start, stopped: () => {}, touched: () => {}, isDebugged: () => false });
  program.stop();
  program.leave();
  assert.equal(mac.started.length, 0);
  await program.ask({ do: 'windows' });
  program.stop();
  await settled();
  assert.equal(mac.asked.at(-1).do, 'stop');
  program.leave();
  assert.equal(mac.started[0].isKilled, true);
});

test('to let it act is another yes of the user than to let it see, and is enough for both', async () => {
  const mac = fakeMacProgram();
  const program = new MacProgram({ start: mac.start, stopped: () => {}, touched: () => {}, isDebugged: () => false });
  const state = () => [program.isUnlocked, program.isUnlockedToAct];
  await program.ask({ do: 'unlock', code: '417' });
  assert.deepEqual(state(), [true, false]);
  await program.ask({ do: 'unlock-hands', code: '902' });
  assert.deepEqual(state(), [true, true]);
  await program.ask({ do: 'unlock', code: '903' });
  assert.deepEqual(state(), [true, true]);
  mac.started[0].say({ id: 0, ok: true, event: 'stopped' });
  assert.deepEqual(state(), [false, false]);
  await program.ask({ do: 'unlock-hands', code: '904' });
  assert.deepEqual(state(), [true, true]);
});

test('a question for the hands that nobody answers in its time is a no too', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const mac = fakeMacProgram(({ do: asked }) => (asked === 'unlock-hands' ? null : {}));
  const program = new MacProgram({ start: mac.start, stopped: () => {}, touched: () => {}, isDebugged: () => false });
  const unlocked = assert.rejects(program.ask({ do: 'unlock-hands', code: '417' }, 5 * ANSWER_MS), why('not-unlocked'));
  await settled();
  t.mock.timers.tick(5 * ANSWER_MS);
  await unlocked;
});

test('somebody at the mouse or the keyboard is told to the app', async () => {
  let touched = 0;
  const mac = fakeMacProgram();
  const program = new MacProgram({
    start: mac.start,
    stopped: () => {},
    touched: () => {
      touched += 1;
    },
    isDebugged: () => false,
  });
  await program.ask({ do: 'windows' });
  mac.started[0].say({ id: 0, ok: true, event: 'touched' });
  assert.equal(touched, 1);
});

test('of an app that is being debugged nothing is unlocked, and no hands begin, from the moment that it is', async () => {
  const mac = fakeMacProgram();
  let isDebugged = false;
  const program = new MacProgram({ start: mac.start, stopped: () => {}, touched: () => {}, isDebugged: () => isDebugged });
  await program.ask({ do: 'unlock-hands', code: '417' });
  await program.ask({ do: 'begin', apps: ['Numbers'], seconds: 60 });
  const { length } = mac.asked;
  isDebugged = true;
  for (const command of [
    { do: 'unlock', code: '417' },
    { do: 'unlock-hands', code: '417' },
    { do: 'begin', apps: ['Numbers'], seconds: 60 },
  ])
    await assert.rejects(program.ask(command), why('debugged'));
  assert.equal(mac.asked.length, length);
  await program.ask({ do: 'windows' });
});

test('a yes and the end of it that come together leave nothing unlocked, and the next one is asked for', async () => {
  const mac = fakeMacProgram();
  const program = new MacProgram({ start: mac.start, stopped: () => {}, touched: () => {}, isDebugged: () => false });
  mac.answer = ({ do: asked }) => (asked === 'unlock-hands' ? null : {});
  const unlocked = program.ask({ do: 'unlock-hands', code: '417' });
  await settled();
  mac.started[0].stdout.emit('data', Buffer.concat([frameOf({ id: 2, ok: true }), frameOf({ id: 0, ok: true, event: 'stopped' })]));
  await unlocked;
  assert.deepEqual([program.isUnlocked, program.isUnlockedToAct], [false, false]);
});

test('one that does not end when it is told to is ended by force', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const mac = fakeMacProgram();
  const program = new MacProgram({ start: mac.start, stopped: () => {}, touched: () => {}, isDebugged: () => false });
  await program.ask({ do: 'windows' });
  program.leave();
  await settled();
  t.mock.timers.tick(END_MS);
  assert.deepEqual(mac.started[0].kills, [undefined], 'it ended by itself');
  mac.isStuck = true;
  await program.ask({ do: 'windows' });
  program.leave();
  t.mock.timers.tick(END_MS - 1);
  assert.deepEqual(mac.started[1].kills, [undefined]);
  t.mock.timers.tick(1);
  assert.deepEqual(mac.started[1].kills, [undefined, 'SIGKILL']);
  assert.equal(mac.started.length, 2);
});

/** A program that is in the middle of an act, which fails with it. */
async function inAnAct(mac) {
  const program = new MacProgram({ start: mac.start, stopped: () => {}, touched: () => {}, isDebugged: () => false });
  const act = { do: 'act', act: { act: 'type', text: 'a' }, on: { id: '7', app: 'Numbers' } };
  mac.answer = ({ do: asked }) => (asked === 'act' ? null : {});
  const failed = assert.rejects(program.ask(act), why('failed'));
  await settled();
  return { program, failed };
}

test('what one that is ended by force in the middle of an act had down is let go of by another, which ends then', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const code of [null, HELD]) {
    const mac = fakeMacProgram();
    const { program, failed } = await inAnAct(mac);
    let isLetGo = null;
    mac.answer = ({ do: asked }) => {
      if (asked === 'let-go') isLetGo = !mac.started[1].isKilled;
      return {};
    };
    mac.started[0].emit('exit', code);
    await failed;
    await settled();
    assert.deepEqual(mac.asked.slice(2), [
      { id: 1, do: 'hello', version: 1 },
      { id: 2, do: 'let-go' },
    ]);
    assert.deepEqual([isLetGo, mac.started[1].kills], [true, [undefined]], 'it ends only once it did it');
    // Nobody asks that one for anything else.
    await program.ask({ do: 'windows' });
    assert.equal(mac.started.length, 3);
  }
});

test('whatever becomes of the one that lets go, there is no third', async () => {
  for (const end of [(child) => child.emit('exit', null), (child) => child.emit('error', new Error('ENOENT'))]) {
    const mac = fakeMacProgram();
    const { failed } = await inAnAct(mac);
    mac.answer = () => null;
    mac.started[0].emit('exit', null);
    await Promise.all([failed, settled()]);
    end(mac.started[1]);
    await settled();
    assert.equal(mac.started.length, 2);
  }
});

test('whether what was left down is up again is known, and after a no it is tried once more', async () => {
  const mac = fakeMacProgram();
  const { program, failed } = await inAnAct(mac);
  assert.equal(await program.isAllUp(), true);
  mac.answer = ({ do: asked }) => (asked === 'let-go' ? { why: 'failed' } : {});
  mac.started[0].emit('exit', null);
  await failed;
  assert.equal(await program.isAllUp(), false);
  mac.answer = () => ({});
  assert.equal(await program.isAllUp(), true);
  const { length } = mac.started;
  assert.equal(await program.isAllUp(), true);
  assert.equal(mac.started.length, length);
});

test('one that ends with something down that would not go up is followed by another, also when its act was over', async () => {
  const mac = fakeMacProgram(({ do: asked }) => (asked === 'act' ? { act: { done: false, why: 'failed', did: 1 } } : {}));
  const program = new MacProgram({ start: mac.start, stopped: () => {}, touched: () => {}, isDebugged: () => false });
  await program.ask({ do: 'act', act: { act: 'type', text: 'a' }, on: { id: '7', app: 'Numbers' } });
  mac.started[0].emit('exit', HELD);
  await settled();
  assert.equal(mac.asked.at(-1).do, 'let-go');
  // One that did nothing has nothing down, whatever it says: there is no chain of them.
  mac.started[1].emit('exit', HELD);
  await settled();
  assert.equal(mac.started.length, 2);
});

test('one that ended by itself let go of all, and so there is no other', async () => {
  const mac = fakeMacProgram();
  const { failed } = await inAnAct(mac);
  mac.started[0].emit('exit', 0);
  await failed;
  assert.equal(mac.started.length, 1);
  const told = fakeMacProgram();
  const { program, failed: ended } = await inAnAct(told);
  program.leave();
  await Promise.all([ended, settled()]);
  assert.deepEqual([told.started.length, told.started[0].kills], [1, [undefined]]);
});

test('one that was left in the middle of an act, and had to be ended by force, is followed by another too', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const mac = fakeMacProgram();
  mac.isStuck = true;
  const { program, failed } = await inAnAct(mac);
  program.leave();
  t.mock.timers.tick(END_MS);
  await Promise.all([failed, settled()]);
  assert.deepEqual(
    mac.asked.slice(-2).map((command) => command.do),
    ['hello', 'let-go'],
  );
});

test('one that was unlocked and ends by itself has stopped all, as when the user ends it, but in an act that says so', async () => {
  for (const [isUnlocked, isActing, expected] of [
    [true, false, 1],
    [false, false, 0],
    [true, true, 0],
  ]) {
    let stopped = 0;
    const mac = fakeMacProgram();
    const program = new MacProgram({
      start: mac.start,
      stopped: () => {
        stopped += 1;
      },
      touched: () => {},
      isDebugged: () => false,
    });
    await program.ask(isUnlocked ? { do: 'unlock-hands', code: '417' } : { do: 'windows' });
    mac.answer = ({ do: asked }) => (asked === 'act' ? null : {});
    const acting = [];
    if (isActing) acting.push(assert.rejects(program.ask({ do: 'act', act: { act: 'type', text: 'a' }, on: { id: '7', app: 'Numbers' } })));
    await settled();
    mac.started[0].emit('exit', null);
    await Promise.all(acting);
    assert.equal(stopped, expected);
  }
});

test('it is in the packed app, for a macOS that has what it uses', () => {
  const execPath = path.join('/Applications', 'Axiboard-Test.app', 'Contents', 'MacOS', 'Axiboard-Test');
  const wanted = path.join('/Applications', 'Axiboard-Test.app', 'Contents', 'Helpers', 'Axiboard-Test Screen.app', 'Contents', 'MacOS', 'axiboard-screen');
  assert.equal(foundProgram({ execPath, release: '23.0.0', exists: (file) => file === wanted }).name, 'Axiboard-Test Screen');
  assert.equal(foundProgram({ execPath, release: '22.6.0', exists: () => true }), null);
  assert.equal(foundProgram({ execPath, release: '25.0.0', exists: () => false }), null);
  assert.equal(foundProgram(), null, 'there is none beside Node');
});

test('one that cannot be started fails what is asked of it', async () => {
  const { start } = foundProgram({ execPath: '/none/Contents/MacOS/None', release: '25.0.0', exists: () => true });
  await assert.rejects(new MacProgram({ start, stopped: () => {}, touched: () => {}, isDebugged: () => false }).ask({ do: 'windows' }), why('failed'));
});

test("it is started with a channel, and with nothing of the app's own environment but the user's", async () => {
  const child = startProgram(process.execPath, { HOME: '/home/a', LANG: 'it_IT.UTF-8', ELECTRON_RUN_AS_NODE: '1', NODE_OPTIONS: '--no-warnings', SECRET: 'x' });
  const said = [];
  child.stdout.on('data', (chunk) => {
    said.push(chunk);
  });
  child.stdin.end('console.log(JSON.stringify([process.env.HOME, process.env.LANG, process.env.ELECTRON_RUN_AS_NODE, process.env.NODE_OPTIONS, process.env.SECRET]))');
  await new Promise((resolve) => {
    child.on('close', resolve);
  });
  assert.deepEqual(JSON.parse(Buffer.concat(said).toString()), ['/home/a', 'it_IT.UTF-8', null, null, null]);
});
