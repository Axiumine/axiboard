// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the user lets the voice do without asking (Settings › Voice): each kind
// is allowed on its own, none is before they say so, and what may not be their
// own wish is still asked about until they allow that too.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { planSaid, resolve, step } = require('../testing/reasoning');
const { fakeListening, settled } = require('../testing/voice-app');
const { talkingTo } = require('../testing/voice-immediate');
const { createToolsApp, worldOnDisk } = require('../testing/voice-tools');

const { voiceChoices } = require(srcPaths.file('src/common/voice-choices'));
const { planContent } = require(srcPaths.file('src/main/manage/plan-content'));
const { Permissions } = require(srcPaths.file('src/main/voice/permissions'));

const BY_HAND = { by: 'hand', hasOthersText: false };
const NOT_SURE = [
  { by: 'name', hasOthersText: false },
  { by: 'hand', hasOthersText: true },
];
/** With these settings on. */
const allowing = (...keys) => new Permissions(() => voiceChoices(Object.fromEntries(keys.map((key) => [key, true]))).permissions);
const ACTIONS = {
  voiceMayWrite: ['open', 'watch', 'add_note', 'put_draft', 'update_plan', 'send_to_session', 'undo_change'],
  voiceMayStart: ['start_empty_session', 'start_empty_session_in_worktree', 'start_more_empty_sessions', 'start_session'],
  voiceMayStop: ['stop_session'],
  voiceMayCarryOut: ['approve_plan'],
  voiceMayUseScreen: ['give_screen_control'],
};

test('nothing is allowed before the user says so, and then only what they said', () => {
  const all = Object.values(ACTIONS).flat();
  assert.deepEqual(
    all.filter((action) => allowing().may(action, BY_HAND)),
    [],
  );
  for (const [key, actions] of Object.entries(ACTIONS))
    assert.deepEqual(
      all.filter((action) => allowing(key).may(action, BY_HAND)),
      actions,
      key,
    );
  assert.deepEqual(
    all.filter((action) => allowing('voiceMayDoLasting', 'voiceMayWhenUnsure').may(action, BY_HAND)),
    [],
  );
});

test("what may not be the user's wish is asked about, until they allow that too", () => {
  for (const heard of NOT_SURE) {
    assert.equal(allowing('voiceMayStop').may('stop_session', heard), false);
    assert.equal(allowing('voiceMayStop', 'voiceMayWhenUnsure').may('stop_session', heard), true);
  }
});

test('for the screen a device is asked whatever they allow, and for the rest it is as the user at the computer', () => {
  const byDevice = { by: 'device', hasOthersText: false };
  const all = allowing('voiceMayStop', 'voiceMayCarryOut', 'voiceMayUseScreen', 'voiceMayWhenUnsure');
  assert.deepEqual([all.may('stop_session', byDevice), all.may('give_screen_control', byDevice), allowing('voiceMayStop').may('stop_session', { ...byDevice, hasOthersText: true })], [true, false, false]);
  const contentOf = (more) => planContent(planSaid({ steps: [step(), step(more)] }), resolve);
  assert.deepEqual([all.mayCarryOut(contentOf({}), byDevice), all.mayCarryOut(contentOf({ apps: ['Numbers'] }), byDevice)], [true, false]);
});

test('a plan begins by itself only with all that its steps do, and when it asks nothing', () => {
  const contentOf = (more, rest = {}) => planContent(planSaid({ steps: [step(), step(more)], ...rest }), resolve);
  const session = { sessions: [{ project: 'p1', prompt: 'Scrivi' }] };
  for (const [content, needs] of [
    [contentOf({}), []],
    [contentOf(session), ['voiceMayStart']],
    [contentOf({ apps: ['Numbers'] }), ['voiceMayUseScreen']],
    [contentOf({ does: ['deletes'] }), ['voiceMayDoLasting']],
    [contentOf({ ...session, apps: ['Numbers'], does: ['publishes'] }), ['voiceMayStart', 'voiceMayUseScreen', 'voiceMayDoLasting']],
  ]) {
    const all = ['voiceMayCarryOut', ...needs];
    assert.equal(allowing(...all).mayCarryOut(content, BY_HAND), true, needs.join());
    for (const missing of all) assert.equal(allowing(...all.filter((key) => key !== missing)).mayCarryOut(content, BY_HAND), false, missing);
    for (const heard of NOT_SURE) assert.equal(allowing(...all).mayCarryOut(content, heard), false);
  }
  assert.equal(allowing('voiceMayCarryOut').mayCarryOut(contentOf({}, { questions: ['Which colour?'] }), BY_HAND), false);
});

test('the screen is given without a yes, and what does not come back only when that is allowed as well', () => {
  const [plain, marked] = [{ marks: [] }, { marks: ['deletes'] }];
  const screen = allowing('voiceMayUseScreen');
  assert.deepEqual([screen.mayUseScreen(plain, false), screen.mayUseScreen(marked, false), screen.mayUseScreen(plain, true), screen.mayPressAll(false)], [true, false, false, false]);
  const lasting = allowing('voiceMayUseScreen', 'voiceMayDoLasting');
  assert.deepEqual([lasting.mayUseScreen(marked, false), lasting.mayPressAll(false), lasting.mayPressAll(true)], [true, true, false]);
  assert.equal(allowing('voiceMayDoLasting').mayPressAll(false), false);
  assert.equal(allowing('voiceMayUseScreen', 'voiceMayDoLasting', 'voiceMayWhenUnsure').mayPressAll(true), true);
});

/** The tools of the model, with these settings on; a question left open would hold node for a minute. */
function tools(t, ...keys) {
  const app = createToolsApp({ world: worldOnDisk(t).world });
  t.after(() => {
    app.host.app.confirmations().closeAll();
  });
  for (const key of keys) app.allowed[key] = true;
  return app;
}

test('a tool of the model does at once what is allowed, and goes on asking about the rest', async (t) => {
  const app = tools(t, 'voiceMayWrite');
  app.conversation.hears('tell trees to look at the menu', 'hand');
  const sent = await app.call('send_to_session', { session: 'Trees', text: 'look at the menu' });
  assert.deepEqual([sent.error, sent.value.status, app.question(), app.did.at(-1)], [undefined, undefined, undefined, ['send', 'trees', 'look at the menu']]);
  assert.equal(app.changes.of('user:voice').length, 1, 'it is in the log all the same');
  app.conversation.hears('stop trees', 'hand');
  assert.equal((await app.call('stop_session', { session: 'Trees' })).value.status, 'waiting');
  assert.equal(app.question().tool, 'stop_session');
});

test('a setting that changes counts from the next thing that is said', async (t) => {
  const app = tools(t);
  const stop = async () => {
    app.conversation.hears('stop trees', 'hand');
    return (await app.call('stop_session', { session: 'Trees' })).value.status;
  };
  assert.equal(await stop(), 'waiting');
  app.host.app.confirmations().closeAll();
  app.allowed.voiceMayStop = true;
  assert.deepEqual([await stop(), app.did.at(-1)], [undefined, ['stop', 'trees']]);
});

test('with the name alone it is asked about, until that is allowed too', async (t) => {
  for (const [keys, status] of [
    [['voiceMayWrite'], 'waiting'],
    [['voiceMayWrite', 'voiceMayWhenUnsure'], undefined],
  ]) {
    const app = tools(t, ...keys);
    app.conversation.hears('tell trees to look at the menu', 'name');
    assert.equal((await app.call('send_to_session', { session: 'Trees', text: 'look at the menu' })).value.status, status);
  }
});

const talking = (...keys) => talkingTo({ voice: { listening: fakeListening(Object.fromEntries(keys.map((key) => [key, true]))).listening } });

test('an empty session in a new worktree opens at once when starting sessions is allowed', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1_000_000 });
  for (const [keys, launched] of [
    [[], 0],
    [['voiceMayStart'], 1],
  ]) {
    const app = talking(...keys);
    Object.assign(app.world.settings, { permissionMode: null, worktree: true });
    void app.say('nuova sessione');
    await settled();
    assert.deepEqual([app.launches.length, app.confirmations.list().length], [launched, 1 - launched]);
    app.confirmations.closeAll();
  }
});

test('with the name alone, more empty sessions open one after the other only when that is allowed too', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1_000_000 });
  for (const [keys, launched] of [
    [['voiceMayStart'], 1],
    [['voiceMayStart', 'voiceMayWhenUnsure'], 2],
  ]) {
    const app = talking(...keys);
    await app.say('nuova sessione', 'name');
    assert.equal(app.immediate.by, 'name');
    void app.say('nuova sessione', 'name');
    await settled();
    assert.equal(app.launches.length, launched);
    app.confirmations.closeAll();
  }
});
