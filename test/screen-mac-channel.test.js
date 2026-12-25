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
const { ANSWER_MS, HELLO_MS, MacProgram, foundProgram, startProgram, whyOf } = require(srcPaths.file('src/main/screen/mac-program'));

const why = expected => (err) => { assert.equal(whyOf(err), expected); return true; };
const settled = () => new Promise((resolve) => { setImmediate(resolve); });

test('an answer is read whole, however it is cut on its way', () => {
  const body = Buffer.from([1, 2, 3, 4, 5]);
  const sent = Buffer.concat([frameOf({ id: 1 }), frameOf({ id: 2 }, body), frameOf({ id: 3 })]);
  for (const size of [1, 3, 9, sent.length]) {
    const reader = new FrameReader();
    const read = [];
    for (let at = 0; at < sent.length; at += size) read.push(...reader.read(sent.subarray(at, at + size)));
    assert.deepEqual(read.map(({ head }) => JSON.parse(head.toString())), [{ id: 1 }, { id: 2 }, { id: 3 }], String(size));
    assert.deepEqual(read.map(({ body: bytes }) => [...bytes]), [[], [...body], []]);
  }
});

test('a command goes as the program reads it, and an answer larger than any picture is not waited for', () => {
  assert.deepEqual(frameFor({ id: 1, do: 'windows' }), frameOf({ id: 1, do: 'windows' }));
  for (const [head, body] of [[MOST_HEAD + 1, 0], [2, MOST_BODY + 1]]) {
    const lengths = Buffer.alloc(8);
    lengths.writeUInt32BE(head, 0);
    lengths.writeUInt32BE(body, 4);
    assert.throws(() => new FrameReader().read(lengths), /too long/);
  }
});

test('the program starts at the first question, greets once, and stays', async () => {
  const mac = fakeMacProgram(({ do: asked }) => (asked === 'look' ? { width: 1, body: Buffer.from('dots') } : {}));
  const program = new MacProgram({ start: mac.start, stopped: () => {} });
  assert.equal(mac.started.length, 0);
  const { fields, body } = await program.ask({ do: 'look', window: '7' });
  assert.deepEqual([fields.width, body.toString()], [1, 'dots']);
  await program.ask({ do: 'windows' });
  assert.deepEqual(mac.asked, [{ id: 1, do: 'hello', version: 1 }, { id: 2, do: 'look', window: '7' }, { id: 3, do: 'windows' }]);
  assert.equal(mac.started.length, 1);
});

test('what it does not do comes with its reason', async () => {
  const mac = fakeMacProgram(({ do: asked }) => (asked === 'hello' ? {} : { why: 'private' }));
  const program = new MacProgram({ start: mac.start, stopped: () => {} });
  await assert.rejects(program.ask({ do: 'windows' }), why('private'));
  mac.answer = () => ({ ok: false });
  await assert.rejects(program.ask({ do: 'windows' }), why('failed'));
  assert.equal(whyOf(new Error('another')), 'failed');
});

test('one of another version is not used', async () => {
  const mac = fakeMacProgram(() => ({ why: 'version' }));
  const program = new MacProgram({ start: mac.start, stopped: () => {} });
  await assert.rejects(program.ask({ do: 'windows' }), why('version'));
  assert.equal(mac.started[0].isKilled, true);
});

test('one that ends, cannot start, or says what is no answer fails what was asked, and the next question starts another', async () => {
  const mac = fakeMacProgram(({ do: asked }) => (asked === 'hello' ? {} : null));
  const program = new MacProgram({ start: mac.start, stopped: () => {} });
  const ends = [
    child => child.emit('exit', 4),
    child => child.emit('error', new Error('ENOENT')),
    child => child.stdout.emit('data', Buffer.alloc(8, 0xff)),
    child => child.say(['not an answer']),
  ];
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
  const program = new MacProgram({ start: mac.start, stopped: () => {} });
  for (const [answer, wait] of [[() => null, HELLO_MS], [({ do: asked }) => (asked === 'hello' ? {} : null), ANSWER_MS]]) {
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
  const program = new MacProgram({ start: mac.start, stopped: () => {} });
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
  const program = new MacProgram({ start: mac.start, stopped: () => {} });
  const unlocked = program.ask({ do: 'unlock', code: '417' }, 5 * ANSWER_MS);
  await settled();
  const [other, again] = [program.ask({ do: 'windows' }), program.ask({ do: 'unlock', code: '902' }, 5 * ANSWER_MS)];
  await settled();
  t.mock.timers.tick(2 * ANSWER_MS);
  assert.equal(mac.started[0].isKilled, false);
  assert.deepEqual(mac.asked.map(command => command.do), ['hello', 'unlock']);
  assert.equal(program.isUnlocked, false);
  // A stop does not wait.
  program.stop();
  assert.equal(mac.asked.at(-1).do, 'stop');
  mac.answer = () => ({});
  mac.started[0].say({ id: 2, ok: true });
  await Promise.all([unlocked, other, again]);
  assert.deepEqual(mac.asked.slice(3).map(command => command.do).sort(), ['unlock', 'windows']);
  assert.equal(program.isUnlocked, true);
});

test('what waited for one that ends meanwhile fails with it', async () => {
  const mac = fakeMacProgram(({ do: asked }) => (asked === 'unlock' ? null : {}));
  const program = new MacProgram({ start: mac.start, stopped: () => {} });
  const waiting = [program.ask({ do: 'unlock', code: '417' }), program.ask({ do: 'windows' })].map(asked => assert.rejects(asked, why('failed')));
  await settled();
  mac.started[0].emit('exit', 0);
  await Promise.all(waiting);
  assert.equal(program.isUnlocked, false);
});

test('a no, a lock and an end all leave it locked', async () => {
  const mac = fakeMacProgram();
  const program = new MacProgram({ start: mac.start, stopped: () => {} });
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
  const program = new MacProgram({ start: mac.start, stopped: () => { stopped += 1; } });
  await program.ask({ do: 'windows' });
  mac.started[0].say({ id: 0, ok: true, event: 'stopped' });
  mac.started[0].say({ id: 99, ok: true });
  assert.equal(stopped, 1);
});

test('a stop is for one that runs, and leaving it ends it', async () => {
  const mac = fakeMacProgram(({ do: asked }) => (asked === 'stop' ? { why: 'failed' } : {}));
  const program = new MacProgram({ start: mac.start, stopped: () => {} });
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

test('it is in the packed app, for a macOS that has what it uses', () => {
  const execPath = path.join('/Applications', 'Axiboard-Test.app', 'Contents', 'MacOS', 'Axiboard-Test');
  const wanted = path.join('/Applications', 'Axiboard-Test.app', 'Contents', 'Helpers', 'Axiboard-Test Screen.app', 'Contents', 'MacOS', 'axiboard-screen');
  assert.equal(foundProgram({ execPath, release: '23.0.0', exists: file => file === wanted }).name, 'Axiboard-Test Screen');
  assert.equal(foundProgram({ execPath, release: '22.6.0', exists: () => true }), null);
  assert.equal(foundProgram({ execPath, release: '25.0.0', exists: () => false }), null);
  assert.equal(foundProgram(), null, 'there is none beside Node');
});

test('one that cannot be started fails what is asked of it', async () => {
  const { start } = foundProgram({ execPath: '/none/Contents/MacOS/None', release: '25.0.0', exists: () => true });
  await assert.rejects(new MacProgram({ start, stopped: () => {} }).ask({ do: 'windows' }), why('failed'));
});

test('it is started with a channel, and with nothing of the app\'s own environment but the user\'s', async () => {
  const child = startProgram(process.execPath, { HOME: '/home/a', LANG: 'it_IT.UTF-8', ELECTRON_RUN_AS_NODE: '1', NODE_OPTIONS: '--no-warnings', SECRET: 'x' });
  const said = [];
  child.stdout.on('data', (chunk) => { said.push(chunk); });
  child.stdin.end('console.log(JSON.stringify([process.env.HOME, process.env.LANG, process.env.ELECTRON_RUN_AS_NODE, process.env.NODE_OPTIONS, process.env.SECRET]))');
  await new Promise((resolve) => { child.on('close', resolve); });
  assert.deepEqual(JSON.parse(Buffer.concat(said).toString()), ['/home/a', 'it_IT.UTF-8', null, null, null]);
});
