// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who may look at the screen (src/main/screen/lookers.ts): a session the user
// started, after a yes on the computer, and a step of a plan they approved.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { SessionLookers, planLooker } = require(srcPaths.file('src/main/screen/lookers'));
const { Consents, CONSENT_MS } = require(srcPaths.file('src/main/screen/consents'));
const { Confirmations } = require(srcPaths.file('src/main/manage/confirmations'));
const { PlanProposals } = require(srcPaths.file('src/main/manage/plan-proposals'));
const { Refusal } = require(srcPaths.file('session-control-messages'));

const saying = reason => err => err instanceof Refusal && reason.test(err.message);
const FIREFOX = { kind: 'app', app: 'Firefox' };

/** Sessions, what is known of them, and the questions they ask. */
function world(meta = {}) {
  const state = { now: 0, metas: { s1: meta }, live: true };
  const confirmations = new Confirmations({ changed: () => {} });
  const consents = new Consents({ given: () => {}, now: () => state.now });
  const lookers = new SessionLookers({
    consents, stopKeys: 'Ctrl+Alt+Backspace', app: { confirmations: () => confirmations }, settingsFor: () => ({ agentSessions: true }),
    db: { getMeta: id => state.metas[id], getCachedSessionInfo: () => ({ aiTitle: 'Fix the parser' }) },
    liveState: () => (state.live ? { sessionId: 's1', type: 'cli', projectPath: '/work/app', runtime: 'codex' } : null),
  });
  /** Allows it with this answer of the user's; resolves the question they were asked, null for none. */
  const allow = async (wanted, yes = true, id = 's1') => {
    const allowed = lookers.of(id).allow(wanted);
    const [question = null] = confirmations.list();
    if (question) confirmations.answer(question.id, yes);
    await allowed;
    return question;
  };
  return { state, confirmations, consents, lookers, allow };
}

test('a session of the user\'s asks them, on the computer alone and with a click', async () => {
  const { allow, confirmations } = world();
  const { title, from, tool, where, answers, details, sessionId } = await allow(FIREFOX);
  assert.deepEqual({ title, from, tool, where, answers, sessionId }, {
    title: 'Look at "Firefox" on your screen for 10 minutes', from: '"Fix the parser"', tool: 'look_at_screen', where: 'computer', answers: undefined, sessionId: 's1',
  });
  const said = Object.fromEntries(details.map(({ label, value }) => [label, value]));
  assert.match(said['It sees'], /window of this program, each time it asks/);
  assert.match(said['It goes to'], /The model of Codex/);
  assert.match(said['It may draw'], /30 seconds/);
  assert.match(said['To end it'], /^Press Ctrl\+Alt\+Backspace, or turn it off in Settings › Features/);
  assert.deepEqual(confirmations.forPhones(), []);
});

test('the question of the whole screen, and of what the user picks, say what is seen', async () => {
  const { allow } = world();
  const whole = await allow({ kind: 'screen' });
  assert.equal(whole.title, 'Look at all that is on your screen for 10 minutes');
  assert.match(whole.details[0].value, /Every window on the display you are at, but not Axiboard's/);
  const picked = await world().allow({ kind: 'picked' });
  assert.equal(picked.title, 'Look at what you share from your screen for 10 minutes');
  assert.match(picked.details[0].value, /cannot tell which program it is, or whether a password manager is on it/);
  assert.equal(picked.details.some(({ label }) => label === 'It may draw'), false);
});

test('no phone hears that a session waits for such a question, or answers it', async () => {
  const { lookers, confirmations } = world();
  const allowed = lookers.of('s1').allow(FIREFOX);
  const [{ id }] = confirmations.list();
  assert.equal(confirmations.answerFromPhone(id, true), false);
  confirmations.answer(id, false);
  await assert.rejects(allowed, saying(/The user said no/));
});

test('a yes lasts some minutes, for that app, and a no does not count as one', async () => {
  const { allow, state } = world();
  assert.ok(await allow(FIREFOX));
  assert.equal(await allow(FIREFOX), null);
  assert.ok(await allow({ kind: 'app', app: 'Gimp' }));
  state.now = CONSENT_MS;
  await assert.rejects(allow(FIREFOX, false), saying(/said no/));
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

test('only a session the user started may look: from the window, the phone or by voice', () => {
  const may = meta => world(meta).lookers.mayLook('s1');
  for (const meta of [undefined, null, {}, { launchedBy: null }, { launchedBy: 'user:phone' }, { launchedBy: 'user:voice' }, { squadId: 'q', squadName: 'lead' }]) assert.equal(may(meta), true, JSON.stringify(meta));
  for (const meta of [{ launchedBy: 's0' }, { launchedBy: 'client:c1' }, { launchedBy: 'someone' }, { squadId: 'q', squadName: 'fixer-1' }, { scheduleId: 'n1' }]) {
    assert.equal(may(meta), false, JSON.stringify(meta));
    assert.throws(() => world(meta).lookers.of('s1'), saying(/Only a session the user started/));
  }
});

// --- A step of a plan ---

const step = (id, apps) => ({ id, text: 'Export it', apps, sessions: [] });
function approved(mode = 'do-it') {
  const plans = new PlanProposals({ changed: () => {} });
  const plan = plans.propose({ goal: 'Export', steps: [step('a', ['Google Chrome', 'Gimp'])], risks: [], touches: [], alternatives: [], questions: [] }, 'click');
  plans.inSight(plan, 1, true);
  assert.equal(plans.approve(plan, mode), 'approved');
  return { plans, begun: plans.begin(plan, 'a') };
}

test('a step looks at the apps the user approved, as the system writes them, and at nothing else', async () => {
  const { plans, begun } = approved();
  const looker = planLooker(plans, begun);
  await looker.allow({ kind: 'app', app: 'google-chrome' });
  await looker.allow({ kind: 'app', app: 'org.gimp.GIMP' });
  for (const wanted of [FIREFOX, { kind: 'app', app: 'Chrome' }, { kind: 'screen' }, { kind: 'picked' }]) await assert.rejects(looker.allow(wanted), saying(/The plan the user approved does not say/));
  assert.match(looker.id, /^plan:/);
  assert.equal(looker.name, 'your plan');
});

test('a step that is over, was stopped or is the user\'s own to do looks at nothing', async () => {
  const { plans, begun } = approved();
  const looker = planLooker(plans, begun);
  plans.stop();
  await assert.rejects(looker.allow({ kind: 'app', app: 'Gimp' }), saying(/The plan the user approved does not say/));
  const guided = approved('guide');
  await assert.rejects(planLooker(guided.plans, guided.begun).allow({ kind: 'app', app: 'Gimp' }), saying(/does not say/));
});
