// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The questions Axiboard asks the user before a tool does what cannot be
// taken back: only a yes is a yes.
const { afterEach, test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { Confirmations, ANSWER_MS, SPOKEN_WAIT_MS, isForPhones } = require(srcPaths.file('src/main/manage/confirmations'));
const { registerConfirmations } = require(srcPaths.file('src/main/ipc/confirmations'));

const question = (sessionId = 's1') => ({ sessionId, from: 'Parser', tool: 'run_task', title: 'Start the task "dev"', details: [{ label: 'Command', value: 'npm run dev' }] });

function make() {
  const told = [];
  return { told, confirmations: new Confirmations({ changed: (list) => told.push(list), now: () => 1000 }) };
}

test('a yes is a yes, and the question is listed until it is answered', async () => {
  const { confirmations, told } = make();
  const { id, answer } = confirmations.request(question());
  assert.deepEqual(confirmations.list(), [{ ...question(), id, askedAt: 1000, expiresAt: 1000 + ANSWER_MS }]);
  assert.equal(confirmations.answer(id, true), true);
  assert.equal(await answer, 'yes');
  assert.deepEqual(confirmations.list(), []);
  assert.deepEqual(
    told.map((list) => list.length),
    [1, 0],
  );
});

test('the first answer wins', async () => {
  const { confirmations } = make();
  const { id, answer } = confirmations.request(question());
  assert.equal(confirmations.answer(id, false), true);
  assert.equal(confirmations.answer(id, true), false);
  assert.equal(await answer, 'no');
});

test('an answer to a question there is not does nothing', () => {
  assert.equal(make().confirmations.answer('none', true), false);
});

test('no answer in time is a no: 9.5 minutes, or the time the caller gives', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { confirmations } = make();
  assert.equal(ANSWER_MS, 570_000);
  const long = confirmations.request(question('a'));
  const short = confirmations.request(question('b'), { timeoutMs: 60_000 });
  t.mock.timers.tick(60_000);
  assert.equal(await short.answer, 'timeout');
  assert.equal(confirmations.list().length, 1);
  t.mock.timers.tick(ANSWER_MS);
  assert.equal(await long.answer, 'timeout');
});

test('a cancelled call is a no, also one that was cancelled before it asked', async () => {
  const { confirmations, told } = make();
  const controller = new AbortController();
  const asked = confirmations.request(question(), { signal: controller.signal });
  controller.abort();
  assert.equal(await asked.answer, 'cancelled');
  const late = confirmations.request(question(), { signal: controller.signal });
  assert.equal(await late.answer, 'cancelled');
  assert.deepEqual(confirmations.list(), []);
  assert.equal(told.length, 2);
});

test('a session that closes, and the app that quits, are a no', async () => {
  const { confirmations } = make();
  const one = confirmations.request(question('a'));
  const two = confirmations.request(question('b'));
  confirmations.sessionClosed('a');
  assert.equal(await one.answer, 'closed');
  assert.equal(confirmations.list().length, 1);
  confirmations.closeAll();
  assert.equal(await two.answer, 'closed');
  confirmations.sessionClosed('nobody');
});

test('one question waits for each session, under whatever id it has', async () => {
  const { confirmations, told } = make();
  const first = confirmations.request(question('a'));
  assert.equal(confirmations.request(question('a')), null);
  confirmations.rekey('a', 'b');
  confirmations.rekey('nobody', 'c');
  assert.equal(confirmations.list()[0].sessionId, 'b');
  assert.equal(confirmations.request(question('b')), null);
  confirmations.sessionClosed('b');
  assert.equal(await first.answer, 'closed');
  assert.equal(told.length, 3);
});

/** What a test left open: its timers would hold the run back. */
const opened = [];
afterEach(() => {
  for (const confirmations of opened.splice(0)) confirmations.closeAll();
});

/** Questions with a clock a test moves, and the first of them asked by voice. */
function spoken(more = {}) {
  const world = { now: 10_000 };
  const confirmations = new Confirmations({ changed: () => {}, now: () => world.now });
  opened.push(confirmations);
  const asked = confirmations.request({ ...question('user:voice'), answers: 'voice-or-click', ...more }, { timeoutMs: 60_000 });
  /** A page shows it for so long, and says so as the pages do; the last time now. */
  const show = (ms, page = 1) => {
    for (let gone = 0; gone < ms; gone += 250) {
      confirmations.inSight(asked.id, page, true);
      world.now += 250;
    }
    confirmations.inSight(asked.id, page, true);
  };
  return Object.assign(world, { confirmations, asked, show, say: (yes, at = world.now) => confirmations.answerByVoice(asked.id, yes, at) });
}

test('a spoken yes counts where the question takes one, and only once it was in sight for a while', async () => {
  const world = spoken();
  world.now += 5000;
  assert.equal(world.say(true), 'not-in-sight', 'no window has shown it yet');
  world.show(SPOKEN_WAIT_MS);
  assert.equal(world.say(true, world.now - 1), 'too-soon', 'the yes began before the wait was over');
  assert.equal(world.say(true, 9000), 'too-soon', 'the yes began before the question was there');
  assert.equal(world.confirmations.list().length, 1);
  world.show(0, 2); // Another window shows it later: the first one counts.
  assert.equal(world.say(true), 'taken');
  assert.equal(await world.asked.answer, 'yes');
  assert.equal(world.say(true), 'not-open');
  assert.equal(SPOKEN_WAIT_MS, 1000);
});

test('a question that is covered, or whose window went, takes no spoken yes until it was in sight again for a while', () => {
  const world = spoken();
  world.show(5000);
  world.confirmations.inSight(world.asked.id, 1, false);
  assert.equal(world.say(true), 'not-in-sight', 'a dialog came over it');
  world.show(750);
  assert.equal(world.say(true), 'too-soon', 'the wait begins again');
  world.show(5000, 2);
  world.confirmations.inSight(world.asked.id, 1, false);
  world.now += 1500;
  world.confirmations.inSight(world.asked.id, 2, true);
  world.now += 1501;
  assert.equal(world.say(true), 'not-in-sight', 'its window says nothing any more');
  world.show(750, 2);
  assert.equal(world.say(true), 'too-soon', 'and so it begins again');
  world.show(1000, 3);
  assert.equal(world.say(true), 'taken');
});

test('a spoken no needs no wait, but not one said before the question was asked', async () => {
  const world = spoken();
  assert.equal(world.say(false, 9999), 'too-soon');
  assert.equal(world.say(false), 'taken');
  assert.equal(await world.asked.answer, 'no');
});

test('a time that is not one is before every question', () => {
  const world = spoken();
  world.show(5000);
  for (const at of [Number.NaN, Number.POSITIVE_INFINITY, world.now + 1]) for (const yes of [true, false]) assert.equal(world.say(yes, at), 'too-soon');
  assert.equal(world.confirmations.list().length, 1);
});

test('where only a click answers, nothing said does: a question that says so, and every one that says nothing', () => {
  for (const answers of ['click', undefined]) {
    const world = spoken({ answers });
    world.show(5000);
    assert.equal(world.say(true), 'click-only');
    assert.equal(world.say(false), 'click-only');
    assert.equal(world.confirmations.answer(world.asked.id, true), true);
  }
});

test('a question for the computer alone is not told to the phones, whose answer to it is none', async () => {
  const { confirmations } = make();
  const here = confirmations.request({ ...question('a'), where: 'computer' });
  const there = confirmations.request(question('b'));
  assert.deepEqual(
    confirmations.list().map(({ id }) => id),
    [here.id, there.id],
  );
  assert.deepEqual(
    confirmations.forPhones().map(({ id }) => id),
    [there.id],
  );
  for (const yes of [true, false]) assert.equal(confirmations.answerFromPhone(here.id, yes), false);
  assert.equal(confirmations.answerFromPhone('none', true), false);
  assert.equal(confirmations.list().length, 2);
  assert.equal(confirmations.answerFromPhone(there.id, true), true);
  assert.equal(await there.answer, 'yes');
  confirmations.answer(here.id, true);
  assert.equal(await here.answer, 'yes');
});

test('a question of the voice stays on the computer, also when whoever asks it does not say so', async () => {
  const told = [];
  const confirmations = new Confirmations({
    changed: (open) => {
      told.push(open);
    },
  });
  const handlers = new Map();
  registerConfirmations(
    {
      handle: (channel, handler) => {
        handlers.set(channel, handler);
      },
    },
    confirmations,
    () => true,
  );
  const asked = confirmations.request({ ...question('user:voice'), answers: 'voice-or-click' });
  // A phone's call has no event; what it is sent of a change is what is for phones (remote-server.ts).
  assert.deepEqual([handlers.get('get-confirmations')(null), told[0].filter(isForPhones)], [[], []]);
  assert.deepEqual(handlers.get('answer-confirmation')(null, asked.id, true), { ok: false });
  assert.deepEqual(
    confirmations.list().map(({ id, where }) => [id, where]),
    [[asked.id, 'computer']],
  );
  confirmations.closeAll();
  assert.equal(await asked.answer, 'closed');
});

test('an answer after the time is over is none, also when the computer slept and no timer ran', async () => {
  for (const how of [(world) => world.confirmations.answer(world.asked.id, true), (world) => world.confirmations.answerFromPhone(world.asked.id, true), (world) => world.say(true) !== 'not-open']) {
    const world = spoken();
    world.show(60_000);
    assert.equal(how(world), false);
    assert.equal(await world.asked.answer, 'timeout');
    assert.deepEqual(world.confirmations.list(), []);
  }
});

test('answers that come together: the first counts, and a yes that finds the question closed does nothing', async () => {
  const world = spoken();
  world.show(5000);
  assert.equal(world.confirmations.answer(world.asked.id, false), true);
  assert.equal(world.say(true), 'not-open');
  assert.equal(await world.asked.answer, 'no');
  const other = spoken();
  other.show(5000);
  other.confirmations.sessionClosed('user:voice');
  other.show(0);
  assert.equal(other.say(true), 'not-open');
  assert.equal(await other.asked.answer, 'closed');
});

test('a second question of the voice does not open while the first waits: a yes is never for one of two', () => {
  const world = spoken();
  assert.equal(world.confirmations.request({ ...question('user:voice'), title: 'Another', answers: 'voice-or-click' }), null);
  assert.equal(world.confirmations.list().length, 1);
});

test('how a question may be answered only goes up, and only for who asked it', () => {
  const world = spoken();
  const { confirmations } = world;
  confirmations.clickOnly('someone else');
  assert.equal(confirmations.list()[0].answers, 'voice-or-click');
  confirmations.clickOnly('user:voice');
  confirmations.clickOnly('user:voice');
  assert.equal(confirmations.list()[0].answers, 'click');
  world.show(5000);
  assert.equal(world.say(true), 'click-only');
  assert.equal(confirmations.answer(world.asked.id, true), true);
});

test('questions that close one another while the windows are told are each closed once', async () => {
  const outcomes = [];
  const confirmations = new Confirmations({
    changed: () => {
      if (outcomes.length === 0 && closing) confirmations.closeAll();
    },
  });
  let closing = false;
  const asked = ['a', 'b', 'c'].map((sessionId) => confirmations.request({ sessionId, from: 'x', tool: 'run_task', title: 't', details: [] }));
  closing = true;
  confirmations.closeAll();
  for (const { answer } of asked) outcomes.push(await answer);
  assert.deepEqual([outcomes, confirmations.list()], [['closed', 'closed', 'closed'], []]);
});
