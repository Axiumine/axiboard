// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The process of the hands, seen from the app (src/main/hands/hand-process.ts):
// a key that a program pressed outlives it, so whatever ends that process,
// another lets go in its place.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const srcPaths = require('../testing/paths');

const { ANSWER_MS, HandProcess } = require(srcPaths.file('src/main/hands/hand-process'));
const { Refusal } = require(srcPaths.file('session-control-messages'));

const PERMIT = { apps: ['Numbers'], seconds: 900 };
const ON = { id: '7', app: 'Numbers' };
const CLICK = { act: 'click', at: { x: 10, y: 20 }, button: 'left', times: 1 };
const NUMBERS = { id: '7', app: 'Numbers', title: 'Budget', pid: 40 };

/** Processes that write down what they are asked, and answer what `answers` has for it. */
function handling(t, answers = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const children = [];
  const told = { touched: 0 };
  const start = () => {
    const child = Object.assign(new EventEmitter(), { asked: [], isEnded: false, kills: 0 });
    child.stdout = Object.assign(new EventEmitter(), { setEncoding: () => {} });
    child.say = (message) => {
      child.stdout.emit('data', `${JSON.stringify(message)}\n`);
    };
    child.stdin = Object.assign(new EventEmitter(), {
      write: (text) => {
        const { id, ...asked } = JSON.parse(text);
        child.asked.push(asked);
        const answer = answers[asked.do];
        if (answer)
          queueMicrotask(() => {
            child.say({ id, ...answer });
          });
      },
      end: () => {
        child.isEnded = true;
      },
    });
    child.kill = (signal) => {
      child.kills += signal === 'SIGKILL' ? 1 : 0;
      child.emit('close', null);
    };
    children.push(child);
    return child;
  };
  const hands = new HandProcess({
    start,
    toPixels: ({ x, y }) => ({ x: x * 2, y: y * 2 }),
    touched: () => {
      told.touched += 1;
    },
  });
  return { children, told, hands };
}
const ANSWERS = { begin: {}, under: { target: NUMBERS }, front: { target: null }, raise: {}, copies: { copies: 5 }, act: { done: { done: true } } };
const cancelled = (err) => err instanceof Refusal && /cancelled/.test(err.message);

test('it is started once, at the first question, and is told places in pixels', async (t) => {
  const { children, hands } = handling(t, ANSWERS);
  assert.equal(children.length, 0);
  await hands.begin(PERMIT);
  assert.deepEqual(await hands.under({ x: 3, y: 4 }), NUMBERS);
  assert.equal(await hands.front(), null);
  assert.equal(await hands.clipboardCount(), 5);
  await hands.raise('7');
  assert.deepEqual(await hands.act(CLICK, ON), { done: true });
  await hands.act({ act: 'drag', from: { x: 1, y: 1 }, to: { x: 2, y: 2 } }, ON);
  await hands.act({ act: 'type', text: 'a' }, ON);
  assert.equal(children.length, 1);
  assert.deepEqual(children[0].asked, [
    { do: 'begin', permit: PERMIT },
    { do: 'under', at: { x: 6, y: 8 } },
    { do: 'front' },
    { do: 'copies' },
    { do: 'raise', window: '7' },
    { do: 'act', act: { ...CLICK, at: { x: 20, y: 40 } }, on: ON },
    { do: 'act', act: { act: 'drag', from: { x: 2, y: 2 }, to: { x: 4, y: 4 } }, on: ON },
    { do: 'act', act: { act: 'type', text: 'a' }, on: ON },
  ]);
});

test('an answer that is an error is one, and one of another kind is no window and nothing done', async (t) => {
  const { hands } = handling(t, { front: { error: 'There is no X11 display' }, under: {}, act: {}, copies: {} });
  await assert.rejects(hands.front(), /There is no X11 display/);
  assert.equal(await hands.under({ x: 1, y: 1 }), null);
  assert.equal(await hands.clipboardCount(), null);
  assert.deepEqual(await hands.act(CLICK, ON), { done: false, why: 'failed', did: null });
});

test('it tells of somebody at the mouse until it ends, and what it says that is no message is nothing', async (t) => {
  const { children, told, hands } = handling(t, ANSWERS);
  await hands.begin(PERMIT);
  const [child] = children;
  child.say({ event: 'touched' });
  child.say({ hello: 1 });
  child.say({ id: 99, target: null });
  assert.equal(told.touched, 1);
  hands.end();
  child.say({ event: 'touched' });
  assert.equal(told.touched, 1);
});

test('a stop is told to one that is there, and starts none', async (t) => {
  const { children, hands } = handling(t, ANSWERS);
  hands.stop();
  hands.end();
  assert.equal(children.length, 0);
  await hands.begin(PERMIT);
  hands.stop();
  assert.deepEqual(children[0].asked.at(-1), { do: 'stop' });
});

test('at the end its input ends, an act that goes on is answered with how far it came, and what else was asked is cancelled', async (t) => {
  const { children, hands } = handling(t, { begin: {} });
  await hands.begin(PERMIT);
  const acting = hands.act(CLICK, ON);
  const looking = hands.front();
  hands.end();
  assert.equal(children[0].isEnded, true);
  await assert.rejects(looking, cancelled);
  children[0].say({ id: 2, done: { done: false, why: 'stopped', did: 3 } });
  assert.deepEqual(await acting, { done: false, why: 'stopped', did: 3 });
  children[0].emit('close', 0);
  assert.equal(children.length, 1, 'it let go by itself');
  void hands.begin(PERMIT);
  assert.equal(children.length, 2, 'the next beginning has another');
});

test('an act that one which was told to end says nothing of was stopped, nobody knows how far on', async (t) => {
  const { children, hands } = handling(t, { begin: {} });
  await hands.begin(PERMIT);
  const acting = hands.act(CLICK, ON);
  hands.end();
  children[0].emit('close', 1);
  assert.deepEqual(await acting, { done: false, why: 'stopped', did: null });
});

test('when it ends by itself another lets go of what is down, with the keys that were lent and the one that was pressed', async (t) => {
  const { children, hands } = handling(t, { begin: {} });
  await hands.begin(PERMIT);
  const [child] = children;
  child.say({ event: 'lends', lent: [{ code: 103, letter: '€' }] });
  child.say({ event: 'holds', held: [{ key: 'main' }] });
  const acting = hands.act({ act: 'keys', keys: { with: ['main'], key: 's' } }, ON);
  child.emit('close', null);
  await assert.rejects(acting, /has ended/);
  assert.equal(children.length, 2);
  assert.deepEqual([children[1].asked, children[1].isEnded], [[{ do: 'let-go', key: 's', lent: [{ code: 103, letter: '€' }], held: [{ key: 'main' }] }], true]);
  // One that cannot be started tells of an error, and of no end or of both.
  children[1].emit('error', new Error('ENOENT'));
  children[1].emit('close', null);
  child.emit('close', null);
  assert.equal(children.length, 2, 'nobody lets go in the place of that one');
});

test('one that cannot be written to, or cannot be started, is not the end of the app', async (t) => {
  const { children, hands } = handling(t);
  const beginning = hands.begin(PERMIT);
  children[0].stdin.emit('error', new Error('EPIPE'));
  children[0].emit('error', new Error('ENOENT'));
  await assert.rejects(beginning, /has ended/);
  assert.equal(children.length, 2);
});

test('an act, and a stop that waits for it to end, have more time to answer', async (t) => {
  const { children, hands } = handling(t, { begin: {} });
  await hands.begin(PERMIT);
  hands.act(CLICK, ON).catch(() => {});
  t.mock.timers.tick(ANSWER_MS);
  hands.stop();
  t.mock.timers.tick(ANSWER_MS);
  assert.equal(children[0].kills, 0);
  t.mock.timers.tick(ANSWER_MS);
  assert.equal(children[0].kills, 1);
});

test('one that does not answer in time is ended, and so is one that does not end when it is told to', async (t) => {
  const { children, hands } = handling(t, { begin: {} });
  await hands.begin(PERMIT);
  const looking = hands.front();
  t.mock.timers.tick(ANSWER_MS);
  await assert.rejects(looking, /has ended/);
  assert.deepEqual([children[0].kills, children.length], [1, 2]);
  await hands.begin(PERMIT);
  hands.end();
  t.mock.timers.tick(ANSWER_MS);
  assert.deepEqual([children[2].kills, children.length], [1, 4]);
  assert.deepEqual(children[3].asked, [{ do: 'let-go', key: null, lent: [], held: [] }]);
  t.mock.timers.tick(ANSWER_MS);
  assert.deepEqual([children[3].kills, children.length], [1, 4], 'nor does that one hang for ever');
});

test('one that waits for the system to let something go up is not ended, in its own place or in that of another', async (t) => {
  const { children, hands, told } = handling(t, { begin: {} });
  await hands.begin(PERMIT);
  hands.end();
  children[0].say({ event: 'waits' });
  t.mock.timers.tick(10 * ANSWER_MS);
  assert.deepEqual([children[0].kills, children.length, told.touched], [0, 1, 0]);
  children[0].emit('close', 0);
  assert.equal(children.length, 1, 'it let go of all');
  await hands.begin(PERMIT);
  children[1].emit('close', null);
  children[2].say({ event: 'waits' });
  t.mock.timers.tick(10 * ANSWER_MS);
  assert.deepEqual([children[2].kills, children.length], [0, 3]);
});

test('what waits for an act that goes on has its time too, and a look has not', async (t) => {
  const { children, hands } = handling(t, { begin: {} });
  await hands.begin(PERMIT);
  hands.act(CLICK, ON).catch(() => {});
  hands.raise('7').catch(() => {});
  hands.begin(PERMIT).catch(() => {});
  t.mock.timers.tick(ANSWER_MS);
  assert.equal(children[0].kills, 0);
  hands.front().catch(() => {});
  t.mock.timers.tick(ANSWER_MS);
  assert.equal(children[0].kills, 1);
});
