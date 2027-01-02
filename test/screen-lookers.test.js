// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who may look at the screen (src/main/screen/lookers.ts): a session the user
// started, after a yes of theirs, at the computer or signed on a phone.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { SessionLookers } = require(srcPaths.file('src/main/screen/lookers'));
const { Consents, CONSENT_MINUTES, REST_MS } = require(srcPaths.file('src/main/screen/consents'));
const { Confirmations } = require(srcPaths.file('src/main/manage/confirmations'));
const { Refusal } = require(srcPaths.file('session-control-messages'));

const saying = (reason) => (err) => err instanceof Refusal && reason.test(err.message);
const FIREFOX = { kind: 'app', app: 'Firefox' };
const CONSENT_MS = CONSENT_MINUTES * 60 * 1000;

const settled = () =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

/** Sessions, what is known of them, and the questions they ask. */
function world(meta = {}) {
  const state = { now: 0, metas: { s1: meta }, live: true, minutes: CONSENT_MINUTES, keys: 'Ctrl+Shift+Backspace', canSign: false, info: { aiTitle: 'Fix the parser' } };
  const confirmations = new Confirmations({ changed: () => {} });
  const consents = new Consents({ changed: () => {}, now: () => state.now });
  const lookers = new SessionLookers({
    consents,
    stopKeys: () => state.keys,
    minutes: () => Promise.resolve(state.minutes),
    canSign: () => Promise.resolve(state.canSign),
    app: { confirmations: () => confirmations },
    settingsFor: () => ({ agentSessions: true }),
    db: { getMeta: (id) => state.metas[id], getCachedSessionInfo: () => state.info },
    liveState: () => (state.live ? { sessionId: 's1', type: 'cli', projectPath: '/work/app', runtime: 'codex' } : null),
  });
  /** The looker of a call of this session that goes on. */
  const lookerOf = (id) => {
    let made;
    void lookers.during(id, (looker) => {
      made = looker;
      return new Promise(() => {});
    });
    return made;
  };
  /** Allows it with this answer of the user's; resolves the question they were asked, null for none. */
  const allow = async (wanted, yes = true, { id = 's1', code = null } = {}) => {
    const allowed = lookerOf(id).allow(wanted, { signal: new AbortController().signal, code });
    allowed.catch(() => {});
    await settled();
    const [question = null] = confirmations.list();
    if (question) confirmations.answer(question.id, yes);
    await allowed;
    return question;
  };
  return { state, confirmations, consents, lookers, lookerOf, allow };
}

test('a drawing is signed with the name the user gave, else the title of the conversation, else none', () => {
  const nameOf = (meta, info) => {
    const { state, lookerOf } = world(meta);
    state.info = info;
    return lookerOf('s1').name;
  };
  assert.equal(nameOf({ name: 'Parser' }, { aiTitle: 'Fix the parser' }), 'Parser');
  assert.equal(nameOf({}, { aiTitle: 'Fix the parser', summary: 'It fails' }), 'Fix the parser');
  assert.equal(nameOf({}, { summary: 'It fails' }), 'It fails');
  assert.equal(nameOf(null, null), null);
});

test('where a phone may sign, the question says what for; what the user picks at the computer is no such thing', async () => {
  const { state, confirmations, lookerOf } = world();
  state.canSign = true;
  const wishOf = async (wanted) => {
    const allowed = lookerOf('s1').allow(wanted, { signal: new AbortController().signal, code: '417' });
    allowed.catch(() => {});
    await settled();
    const [{ id, where }] = confirmations.list();
    const [wish, told] = [confirmations.wishOf(id), confirmations.toSign()[0]?.details ?? []];
    confirmations.answer(id, true);
    await allowed;
    return [where, wish, told.some(({ value }) => value.includes('417'))];
  };
  assert.deepEqual(await wishOf(FIREFOX), ['signed', { app: 'Firefox', hands: false, minutes: 10 }, false]);
  assert.deepEqual(await wishOf({ kind: 'screen' }), ['signed', { app: null, hands: false, minutes: 10 }, false]);
  assert.deepEqual(await wishOf({ kind: 'picked' }), ['computer', null, false]);
});

test("a session of the user's asks them, on the computer alone, and a click answers", async () => {
  const { allow } = world();
  const { title, from, tool, where, answers, details, sessionId } = await allow(FIREFOX);
  assert.deepEqual(
    { title, from, tool, where, answers, sessionId },
    {
      title: 'Look at "Firefox" on your screen for 10 minutes',
      from: '"Fix the parser"',
      tool: 'look_at_screen',
      where: 'computer',
      answers: undefined,
      sessionId: 's1',
    },
  );
  const said = Object.fromEntries(details.map(({ label, value }) => [label, value]));
  assert.match(said['It sees'], /window of this program, each time it asks/);
  assert.match(said['It goes to'], /The model of Codex.*The session can tell the others of its squad what it saw\.$/);
  assert.match(said['It may draw'], /30 seconds/);
  assert.match(said['To end it'], /^Press Ctrl\+Shift\+Backspace, or turn it off in Settings › Features\.$/);
});

test('keys that another program has are not named in the question', async () => {
  const { allow, state } = world();
  state.keys = null;
  const { details } = await allow(FIREFOX);
  assert.equal(details.at(-1).value, 'Turn it off in Settings › Features.');
});

test('the question of the whole screen, and of what the user picks, say what is seen', async () => {
  const { allow } = world();
  const whole = await allow({ kind: 'screen' });
  assert.equal(whole.title, 'Look at all that is on your screen for 10 minutes');
  assert.match(whole.details[0].value, /Every window on the display you are at, but not Axiboard's/);
  assert.match(whole.details[0].value, /notifications.*password manager.*extension/s);
  const picked = await world().allow({ kind: 'picked' });
  assert.equal(picked.title, 'Look at what you share from your screen for 10 minutes');
  assert.match(picked.details[0].value, /cannot tell which program it is, or whether a password manager is on it/);
  assert.equal(
    picked.details.some(({ label }) => label === 'It may draw'),
    false,
  );
});

test('no paired phone hears of it or says yes to it, whether the Mac asks for Touch ID too or not', async () => {
  for (const code of [null, '417']) await staysHere(code);
});

async function staysHere(code) {
  const { lookerOf, confirmations } = world();
  const allowed = lookerOf('s1').allow(FIREFOX, { signal: new AbortController().signal, code });
  await settled();
  const [{ id }] = confirmations.list();
  assert.deepEqual([confirmations.forPhones(), confirmations.answerFromPhone(id, true)], [[], false]);
  confirmations.answer(id, false);
  await assert.rejects(allowed, saying(/The user said no/));
}

test('a yes lasts some minutes, for that app, and a no does not count as one', async () => {
  const { allow, state } = world();
  assert.ok(await allow(FIREFOX));
  assert.equal(await allow(FIREFOX), null);
  assert.ok(await allow({ kind: 'app', app: 'Gimp' }));
  state.now = CONSENT_MS;
  await assert.rejects(allow(FIREFOX, false), saying(/said no/));
  state.now += REST_MS;
  assert.ok(await allow(FIREFOX));
});

test('a yes to an app is none to the whole screen, and the other way round it is', async () => {
  const { allow } = world();
  assert.ok(await allow(FIREFOX));
  assert.ok(await allow({ kind: 'screen' }));
  assert.equal(await allow({ kind: 'app', app: 'Gimp' }), null);
});

test('a session that closed while the user thought about it gets nothing', async () => {
  const { allow, state, consents } = world();
  const allowed = allow(FIREFOX);
  state.live = false;
  await assert.rejects(allowed, saying(/not open/));
  assert.equal(consents.has('s1', 'Firefox'), false);
});

test('the question has the code that the Mac will ask with, and is asked again when the Mac asks again', async () => {
  const { allow } = world();
  const { details, where } = await allow(FIREFOX, true, { code: '417' });
  const said = details.find(({ label }) => label === 'Then your Mac asks').value;
  assert.match(said, /Touch ID or your password, with the code 417/);
  assert.match(said, /another code, or none, cancel it/);
  assert.equal(where, 'computer');
  assert.equal(await allow(FIREFOX), null);
  assert.ok(await allow(FIREFOX, true, { code: '902' }));
});

test('after a no the same session does not ask again for some minutes; another may', async () => {
  const { allow, state } = world();
  state.metas.s2 = {};
  await assert.rejects(allow(FIREFOX, false), saying(/said no/));
  await assert.rejects(allow({ kind: 'screen' }), saying(/said no a moment ago/));
  assert.ok(await allow(FIREFOX, true, { id: 's2' }));
  state.now = REST_MS;
  assert.ok(await allow(FIREFOX));
});

test('a stop closes the question, and a yes given at that very moment is none', async () => {
  const { lookerOf, confirmations, consents } = world();
  for (const answer of [
    () => {},
    () => {
      confirmations.answer(confirmations.list()[0].id, true);
    },
  ]) {
    const ending = new AbortController();
    const allowed = lookerOf('s1').allow(FIREFOX, { signal: ending.signal, code: null });
    await settled();
    answer();
    ending.abort();
    await assert.rejects(allowed, saying(/cancelled/));
    assert.deepEqual([confirmations.list(), consents.has('s1', 'Firefox')], [[], false]);
  }
});

test('there is something to end from the moment a session asks: until the no, and with no gap before the yes', async () => {
  const { lookerOf, confirmations, consents } = world();
  const ask = async (signal = new AbortController().signal) => {
    const allowed = lookerOf('s1').allow(FIREFOX, { signal, code: null });
    assert.equal(consents.isAny, true, 'from the moment it asks');
    await settled();
    assert.deepEqual([consents.isAny, consents.hasSome('s1')], [true, false]);
    return { allowed, answer: (yes) => confirmations.answer(confirmations.list()[0].id, yes) };
  };
  const closed = new AbortController();
  const stopped = await ask(closed.signal);
  closed.abort();
  await assert.rejects(stopped.allowed, Refusal);
  assert.equal(consents.isAny, false);

  const said = await ask();
  // Its id changes while the user thinks about it: the yes is for the one it has now.
  consents.rekey('s1', 's2');
  const seen = [];
  const { give } = Consents.prototype;
  consents.give = (...args) => {
    seen.push(consents.isAny);
    give.apply(consents, args);
  };
  said.answer(true);
  await said.allowed;
  assert.deepEqual([...seen, consents.isAny, consents.hasSome('s1'), consents.hasSome('s2')], [true, true, false, true]);

  consents.endAll();
  const refused = await ask();
  refused.answer(false);
  await assert.rejects(refused.allowed, Refusal);
  assert.equal(consents.isAny, false);
});

test('a yes may be taken back, and says whether it still lasts', async () => {
  const { allow, lookerOf, state } = world();
  const looker = lookerOf('s1');
  assert.equal(looker.mayStill(FIREFOX), false);
  await allow(FIREFOX);
  assert.deepEqual([looker.mayStill(FIREFOX), looker.mayStill({ kind: 'screen' })], [true, false]);
  looker.takeBack(FIREFOX);
  assert.equal(looker.mayStill(FIREFOX), false);
  await allow({ kind: 'screen' });
  assert.equal(looker.mayStill(FIREFOX), true);
  state.now = CONSENT_MS;
  assert.equal(looker.mayStill(FIREFOX), false);
});

test('where nobody would know that the screen is locked a yes is shorter, and the question says how long', async () => {
  const { allow, state } = world();
  state.minutes = 3;
  assert.equal((await allow(FIREFOX)).title, 'Look at "Firefox" on your screen for 3 minutes');
  state.now = 3 * 60 * 1000;
  assert.ok(await allow(FIREFOX));
});

test('a session that changes its id while it looks is known by the new one: its images, its yes, and its no', async () => {
  const { lookerOf, confirmations, consents, state } = world();
  state.metas.s2 = {};
  const looker = lookerOf('s1');
  const allowed = looker.allow(FIREFOX, { signal: new AbortController().signal, code: null });
  await settled();
  consents.rekey('s1', 's2');
  confirmations.answer(confirmations.list()[0].id, true);
  await allowed;
  assert.deepEqual([looker.id, looker.mayStill(FIREFOX), consents.has('s2', 'Firefox')], ['s2', true, true]);
  looker.takeBack(FIREFOX);
  assert.deepEqual([looker.mayStill(FIREFOX), consents.has('s2', 'Firefox')], [false, false]);

  const refused = lookerOf('s2').allow(FIREFOX, { signal: new AbortController().signal, code: null });
  await settled();
  consents.rekey('s2', 's3');
  confirmations.answer(confirmations.list()[0].id, false);
  await assert.rejects(refused, saying(/said no/));
  assert.deepEqual([consents.rests('s2'), consents.rests('s3')], [false, true]);
});

test('once a call is over its session is not followed any more', async () => {
  const { lookers, consents } = world();
  let looker;
  assert.equal(
    await lookers.during('s1', (made) => {
      looker = made;
      return Promise.resolve('seen');
    }),
    'seen',
  );
  consents.rekey('s1', 's2');
  assert.equal(looker.id, 's1');
});

test('only a session the user started may look: from the window, the phone or by voice', async () => {
  const may = (meta) => world(meta).lookers.mayLook('s1');
  for (const meta of [undefined, null, {}, { launchedBy: null }, { launchedBy: 'user:phone' }, { launchedBy: 'user:voice' }, { squadId: 'q', squadName: 'lead' }]) assert.equal(may(meta), true, JSON.stringify(meta));
  for (const meta of [{ launchedBy: 's0' }, { launchedBy: 'client:c1' }, { launchedBy: 'someone' }, { squadId: 'q', squadName: 'fixer-1' }, { scheduleId: 'n1' }]) {
    assert.equal(may(meta), false, JSON.stringify(meta));
    await assert.rejects(
      world(meta).lookers.during('s1', () => Promise.resolve()),
      saying(/Only a session the user started/),
    );
  }
});
