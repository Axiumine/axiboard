// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// opencode-tools.ts: a chosen model or effort, stop, state and a squad's wake through the session's service.
const srcPaths = require('../testing/paths');
const { HOME, APP, STATE_HOME, liveSession, makeTools, launch, opencodeAnswers, openCodeWorld, meanwhile } = require('./helpers/opencode-tools-app');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { NOT_STARTED } = require(srcPaths.file('opencode-tools'));

test('a chosen model or effort is checked with the service before the start, when it runs; nothing is asked without one', async (t) => {
  const made = makeTools(t, { answer: opencodeAnswers(openCodeWorld()) });
  const check = (options, more = {}) => meanwhile(made, made.tools.checkChoice({ launchId: 'ses_new', projectPath: APP, isNew: true, options, shell: '/bin/zsh', ...more }));
  assert.equal(await check({}), null);
  assert.equal(await check({ opencodeModel: '', opencodeEffort: '' }), null);
  assert.deepEqual([made.services, made.record], [[], []], 'no service, no request');
  assert.deepEqual(await check({ opencodeModel: 'fake/fake2', opencodeEffort: 'deep' }), { model: 'fake/fake2', variant: 'deep', isChecked: true, stateHome: STATE_HOME });
  assert.deepEqual(await check({ opencodeEffort: 'high' }), { model: 'fake/fake', variant: 'high', isChecked: true, stateHome: STATE_HOME }, "an effort alone: the folder's model");
  assert.deepEqual(await check({ opencodeModel: 'fake/nope' }), { error: 'OpenCode has no model named "fake/nope" for this folder. Available: fake/fake, fake/fake2.' });
  assert.deepEqual(await check({ opencodeModel: 'fake/fake', opencodeEffort: 'max' }), { error: 'The model "fake/fake" has no effort named "max". Available: low, high.' });
  assert.deepEqual(
    made.record.filter(([method]) => method !== 'GET'),
    [],
    'nothing is created or changed',
  );
  assert.deepEqual([...new Set(made.record.map(([, apiPath, directory]) => `${apiPath} ${directory}`))].sort(), [`/api/model ${APP}`, `/api/model/default ${APP}`], 'only the lists, for the folder');
  assert.equal(made.services[0].stateHome, path.join(HOME, '.local', 'state'), "the app's own idea of where the service is");
});

test('without a service before the start, the names wait for it; an effort alone for a new session is then refused before it starts', async (t) => {
  const made = makeTools(t, { discovered: () => false });
  const check = (options, more = {}) => made.tools.checkChoice({ launchId: 'ses_new', projectPath: APP, isNew: true, options, shell: '/bin/zsh', ...more });
  const model = await check({ opencodeModel: 'p/m' });
  assert.deepEqual(model, { model: 'p/m', variant: undefined, isChecked: false });
  assert.deepEqual(made.record, [], 'only the registration was looked for');
  const planned = launch(made, { options: { opencodeModel: 'p/m' }, choice: model });
  assert.deepEqual([planned.plan.mode, planned.plan.model, planned.plan.isChecked], ['required', 'p/m', false]);
  assert.equal(made.prepared.at(-1).input.isChecked, false, 'the preparation checks them');
  const alone = await check({ opencodeEffort: 'high' });
  assert.deepEqual(alone, { model: undefined, variant: 'high', isChecked: false });
  const launchDir = path.join(made.dataDir, 'opencode-launch');
  const before = fs.readdirSync(launchDir).length;
  assert.deepEqual(made.tools.plan({ launchId: 'ses_e', projectPath: APP, isNew: true, options: { opencodeEffort: 'high' }, shell: '/bin/zsh', choice: alone }), { error: NOT_STARTED });
  assert.equal(fs.readdirSync(launchDir).length, before, 'nothing is made');
  // A resumed session has a model of its own: the preparation reads it.
  const resumed = await check({ opencodeEffort: 'high' }, { launchId: 'ses_old', isNew: false });
  assert.equal(made.tools.plan({ launchId: 'ses_old', projectPath: APP, isNew: false, options: { opencodeEffort: 'high' }, shell: '/bin/zsh', choice: resumed }).mode, 'required');
  // Where the script cannot be used, nothing is asked: plan refuses it.
  for (const [platform, shell, customArgs] of [
    ['win32', 'C:\\x\\powershell.exe', ''],
    ['darwin', '/opt/none/fish', ''],
    ['darwin', '/bin/zsh', '--standalone'],
  ]) {
    const nowhere = makeTools(t, { platform, answer: opencodeAnswers(openCodeWorld()) });
    const result = await nowhere.tools.checkChoice({ launchId: 'ses_new', projectPath: APP, isNew: true, options: { opencodeModel: 'fake/fake', customArgs }, shell });
    assert.deepEqual([result, nowhere.services], [{ model: 'fake/fake', variant: undefined, isChecked: false }, []], shell);
  }
});

test("plan takes what was checked: the preparation does not check again, and an effort alone gets the folder's model", async (t) => {
  const made = makeTools(t);
  const choice = { model: 'fake/fake', variant: 'high', isChecked: true, stateHome: STATE_HOME };
  const { plan } = launch(made, { options: { opencodeEffort: 'high' }, choice });
  assert.deepEqual([plan.mode, plan.model, plan.variant, plan.isChecked], ['required', 'fake/fake', 'high', true]);
  const { input } = made.prepared[0];
  // Checked with the service of that state folder: the preparation checks again if the script names another (opencode-launch.js).
  assert.deepEqual([input.model, input.variant, input.isChecked, input.checkedIn, input.deadlineMs], ['fake/fake', 'high', true, STATE_HOME, 9500]);
  // What was asked, for another service to answer: an effort alone takes that service's model.
  assert.deepEqual(input.asked, { model: undefined, variant: 'high' });
});

test('a resumed session at work is not changed: refused before it starts', async (t) => {
  const world = openCodeWorld({ active: new Set(['ses_kid']), parents: { ses_kid: 'ses_old' } });
  const made = makeTools(t, { answer: opencodeAnswers(world) });
  const check = () => meanwhile(made, made.tools.checkChoice({ launchId: 'ses_old', projectPath: APP, isNew: false, options: { opencodeModel: 'fake/fake' }, shell: '/bin/zsh' }));
  assert.deepEqual(await check(), { error: NOT_STARTED }, 'its subagent works');
  world.active.clear();
  assert.deepEqual(await check(), { model: 'fake/fake', variant: undefined, isChecked: true, stateHome: STATE_HOME });
  assert.deepEqual(
    made.record.filter(([method]) => method !== 'GET'),
    [],
  );
});

test('a wrong name found during the preparation reaches the caller in its own words; any other failure as the design says', async (t) => {
  const made = makeTools(t);
  const refusal = 'OpenCode has no model named "p/nope" for this folder. Available: p/m.';
  const first = launch(made, { options: { opencodeModel: 'p/nope' } });
  made.prepared[0].finish({ ok: false, error: 'the model is not in the list', refusal });
  assert.deepEqual(await first.waited, { ok: false, error: refusal });
  const second = launch(made, { key: 'temp-2', launchId: 'ses_two', options: { opencodeModel: 'p/m' } });
  made.prepared[1].finish({ ok: false, error: 'the session is working' });
  assert.deepEqual(await second.waited, { ok: false, error: NOT_STARTED });
});

test('stop goes through the service for a session with the tools or a chosen model, the deepest subagent first', async (t) => {
  const world = openCodeWorld({
    active: new Set(['ses_new', 'ses_kid', 'ses_other']),
    parents: { ses_kid: 'ses_new' },
    automations: [
      { id: 'aut_1', sessionID: 'ses_kid', status: 'active' },
      { id: 'aut_2', sessionID: 'ses_other', status: 'active' },
    ],
  });
  const made = makeTools(t, { answer: opencodeAnswers(world) });
  const { session } = launch(made);
  const stopping = made.tools.stop('temp-1', session);
  assert.ok(stopping instanceof Promise);
  assert.deepEqual(await meanwhile(made, stopping), { stopped: true, automations: 1 });
  assert.deepEqual([...world.active], ['ses_other']);
  assert.deepEqual(
    made.record.filter(([method]) => method === 'POST').map(([, apiPath]) => apiPath),
    ['/api/session/ses_kid/interrupt', '/api/session/ses_new/interrupt'],
  );
  // The tools off, but a model chosen: through the service too.
  const chosen = makeTools(t, { settings: { [APP]: false }, answer: opencodeAnswers(openCodeWorld({ active: new Set(['ses_new']) })) });
  const withModel = launch(chosen, { options: { opencodeModel: 'fake/fake' } });
  assert.deepEqual(await meanwhile(chosen, chosen.tools.stop('temp-1', withModel.session)), { stopped: true, automations: 0 });
});

test("the Stop button stops a session with the tools off and no model in its service too: the user's own choice", async (t) => {
  const world = openCodeWorld({ active: new Set(['ses_new', 'ses_kid', 'ses_other']), parents: { ses_kid: 'ses_new' } });
  const off = makeTools(t, { settings: { [APP]: false }, answer: opencodeAnswers(world) });
  const plain = launch(off);
  assert.deepEqual([off.services, off.record], [[], []], 'nothing asked until the Stop');
  assert.deepEqual(await meanwhile(off, off.tools.stop('temp-1', plain.session)), { stopped: true, automations: 0 });
  assert.deepEqual(
    off.record.filter(([method]) => method === 'POST').map(([, apiPath]) => apiPath),
    ['/api/session/ses_kid/interrupt', '/api/session/ses_new/interrupt'],
  );
  assert.deepEqual([...world.active], ['ses_other']);
  assert.deepEqual(
    off.record.filter(([method]) => method !== 'GET' && method !== 'POST'),
    [],
    'nothing deleted',
  );
  // Not confirmed: said, as for any other session.
  const down = makeTools(t, { settings: { [APP]: false }, answer: () => ({ status: 0, body: null }) });
  assert.deepEqual(await meanwhile(down, down.tools.stop('temp-1', launch(down).session)), { stopped: false, automations: 'not checked' });
  // What it says the session does, and everything else, still waits for the tools or a chosen model.
  assert.equal(off.tools.state('temp-1'), null);
});

test('without a service of 2.4.1 or newer to stop it in, the Stop button closes the terminal alone, as before', async (t) => {
  // None registered: nothing is asked, and the answer comes at once.
  const none = makeTools(t, { settings: { [APP]: false }, discovered: () => false });
  assert.equal(none.tools.stop('temp-1', launch(none).session), null);
  assert.equal(
    none.services.reduce((sum, service) => sum + service.discoveries, 0),
    0,
  );
  // Registered, but not reachable, or older than 2.4.1: only its registration and /api/info were read.
  for (const [what, more] of [
    ['its process has ended', { registered: () => true, discovered: () => false, reason: 'gone' }],
    ['its registration went meanwhile', { registered: () => true, discovered: () => false, reason: 'missing' }],
    ['2.4.0', { version: '2.4.0' }],
    ['no version', { version: null }],
  ]) {
    const made = makeTools(t, { settings: { [APP]: false }, answer: opencodeAnswers(openCodeWorld({ active: new Set(['ses_new']) })), ...more });
    assert.equal(await meanwhile(made, made.tools.stop('temp-1', launch(made).session)), null, what);
    assert.equal(made.services[0].discoveries, 1, `${what}: its registration was read`);
    assert.deepEqual(made.record, [], `${what}: no request about the session`);
  }
});

test('stop leaves the terminal alone to decide, as before, where the app does not use the service', async (t) => {
  // Its own server (--server) or Windows, a session the app does not know as OpenCode's, an OpenCode too old.
  const own = makeTools(t, { answer: opencodeAnswers(openCodeWorld()) });
  assert.equal(own.tools.stop('temp-1', launch(own, { options: { customArgs: '--server' } }).session), null);
  const windows = makeTools(t, { platform: 'win32' });
  assert.equal(windows.tools.stop('temp-1', launch(windows, { shell: 'C:\\x\\powershell.exe' }).session), null);
  assert.equal(own.tools.stop('x', liveSession()), null);
  const old = makeTools(t, { version: '2.3.9' });
  assert.equal(await meanwhile(old, old.tools.stop('temp-1', launch(old).session)), null);
  // An id that is not one of OpenCode's cannot be a session of its service.
  const odd = makeTools(t, { answer: opencodeAnswers(openCodeWorld()) });
  assert.equal(odd.tools.stop('old-session', launch(odd, { key: 'old-session', launchId: 'old-session', isNew: false }).session), null);
  assert.deepEqual([odd.services, odd.record], [[], []]);
  // No service registered at all: the TUI runs its own server, which ends with it. Nothing is asked, at once.
  const missing = makeTools(t, { discovered: () => false });
  assert.equal(missing.tools.stop('temp-1', launch(missing).session), null);
  assert.equal(
    missing.services.reduce((sum, service) => sum + service.discoveries, 0),
    0,
  );
  // Registered when the stop began, gone when it could not confirm: as without one.
  let registered = true;
  const gone = makeTools(t, {
    discovered: () => registered,
    answer: () => {
      registered = false;
      return { status: 0, body: null };
    },
  });
  assert.equal(await meanwhile(gone, gone.tools.stop('temp-1', launch(gone).session)), null);
});

test('stop says when it could not confirm, and never stops a session that Axiboard started', async (t) => {
  const down = makeTools(t, { answer: opencodeAnswers(openCodeWorld({ down: true })) });
  assert.deepEqual(await meanwhile(down, down.tools.stop('temp-1', launch(down).session)), { stopped: false, automations: 'not checked' });
  // A subagent's id that is also another open session of the app (started with start_session) is left as it is.
  const world = openCodeWorld({ active: new Set(['ses_new', 'ses_started']), parents: { ses_started: 'ses_new' } });
  const made = makeTools(t, { answer: opencodeAnswers(world) });
  const { session } = launch(made);
  launch(made, { key: 'temp-2', launchId: 'ses_started' });
  assert.deepEqual(await meanwhile(made, made.tools.stop('temp-1', session)), { stopped: true, automations: 0 });
  assert.deepEqual([...world.active], ['ses_started']);
});

test('state: what a session the app uses the service for does, by the id the app has for it now', async (t) => {
  const world = openCodeWorld({ parents: { ses_kid: 'ses_new' } });
  const made = makeTools(t, { answer: opencodeAnswers(world) });
  const { session } = launch(made);
  assert.equal(await meanwhile(made, made.tools.state('temp-1')), 'idle');
  world.active.add('ses_kid');
  assert.equal(await meanwhile(made, made.tools.state('temp-1')), 'working', 'its subagent works');
  session.realSessionId = 'ses_new'; // re-keyed
  assert.equal(await meanwhile(made, made.tools.state('ses_new')), 'working');
  world.down = true;
  assert.equal(await meanwhile(made, made.tools.state('ses_new')), 'unknown', 'an error of the API');
  assert.equal(made.tools.state('nobody'), null);
  // Where the app does not use the service, or there is none: the terminal's records alone.
  const off = makeTools(t, { settings: { [APP]: false }, answer: opencodeAnswers(openCodeWorld()) });
  launch(off);
  assert.equal(off.tools.state('temp-1'), null);
  const missing = makeTools(t, { discovered: () => false });
  launch(missing);
  assert.equal(missing.tools.state('temp-1'), null);
});

test("a squad's wake goes through the session's service, by the id OpenCode has for it; a session without the tools gets none", async (t) => {
  const world = openCodeWorld();
  const answer = (method, apiPath, options) => {
    if (method === 'POST' && apiPath === '/api/session/ses_new/prompt') return { status: 200, body: { data: { id: options.body.id, type: 'user' } } };
    if (apiPath === '/api/session/ses_new/inbox') return { status: 200, body: { data: [] } };
    if (apiPath === '/api/session/ses_new/message/msg_a') return { status: 404, body: null };
    return opencodeAnswers(world)(method, apiPath, options);
  };
  const made = makeTools(t, { answer });
  const { session } = launch(made);
  assert.equal(made.tools.hasTools('temp-1'), true);
  assert.equal(await meanwhile(made, made.tools.prompt('temp-1', 'Wake up', 'msg_a')), 'sent');
  assert.deepEqual(made.record.at(-1), ['POST', '/api/session/ses_new/prompt', undefined, null]);
  assert.equal(await meanwhile(made, made.tools.findPrompt('temp-1', 'msg_a')), 'missing');
  session.realSessionId = 'ses_new'; // re-keyed
  assert.equal(made.tools.hasTools('ses_new'), true);
  assert.equal(await meanwhile(made, made.tools.prompt('ses_new', 'Wake up', 'msg_a')), 'sent');

  for (const off of [makeTools(t, { settings: { [APP]: false }, answer }), makeTools(t, { platform: 'win32', answer })]) {
    launch(off);
    assert.equal(off.tools.hasTools('temp-1'), false);
    assert.equal(await meanwhile(off, off.tools.prompt('temp-1', 'Wake up', 'msg_a')), 'failed');
    assert.equal(await meanwhile(off, off.tools.findPrompt('temp-1', 'msg_a')), 'unknown');
    assert.equal(
      off.record.some(([method, apiPath]) => method === 'POST' && String(apiPath).endsWith('/prompt')),
      false,
      'nothing sent',
    );
  }
  assert.equal(made.tools.hasTools('nobody'), false);
  assert.equal(await made.tools.prompt('nobody', 'Wake up', 'msg_a'), 'failed');
  assert.equal(await made.tools.findPrompt('nobody', 'msg_a'), 'unknown');
});

test('a service that is registered and alive but does not answer as it should: the stop is not confirmed, never left to the terminal', async (t) => {
  for (const reason of ['unreachable', 'starting', 'mismatch', 'refused', 'unsafe', 'broken']) {
    const made = makeTools(t, { registered: () => true, discovered: () => false, reason, answer: opencodeAnswers(openCodeWorld()) });
    assert.deepEqual(await meanwhile(made, made.tools.stop('temp-1', launch(made).session)), { stopped: false, automations: 'not checked' }, reason);
    assert.deepEqual(made.record, [], `${reason}: nothing asked about the session`);
  }
});

test("Stop has one deadline, under the phone's 20 s: then every pending request is aborted, and the stop is not confirmed", async (t) => {
  const waits = [];
  const never = (method, apiPath, { signal }) =>
    new Promise((resolve) => {
      waits.push(apiPath);
      signal.addEventListener('abort', () => resolve({ status: 0, body: null }));
    });
  // The requests of the stop, its discovery, and the look at the registration after a stop that was not confirmed.
  let discoveries = 0;
  const thenHangs = { discover: false };
  const afterUnconfirmed = {
    answer: () => {
      thenHangs.discover = ++discoveries > 0;
      return { status: 0, body: null };
    },
    hangs: thenHangs,
  };
  for (const [what, more] of [
    ['its requests', { answer: never }],
    ['its discovery', { hangs: { discover: true } }],
    ['the look afterwards', afterUnconfirmed],
  ]) {
    const made = makeTools(t, more);
    const stopping = made.tools.stop('temp-1', launch(made).session);
    let result = null;
    stopping.then((value) => {
      result = value;
    });
    await made.timers.advance(14_999);
    assert.equal(result, null, `${what}: still waiting`);
    await made.timers.advance(1);
    assert.deepEqual(result, { stopped: false, automations: 'not checked' }, what);
  }
  assert.deepEqual(waits, ['/api/session/active'], 'the one request that was pending was aborted');
});

test('stop_session on a session whose terminal has ended: the same stop in the service, by its id', async (t) => {
  const world = openCodeWorld({ active: new Set(['ses_gone', 'ses_kid', 'ses_other']), parents: { ses_kid: 'ses_gone' } });
  const made = makeTools(t, { answer: opencodeAnswers(world) });
  assert.deepEqual(await meanwhile(made, made.tools.stopEnded('ses_gone', APP)), { stopped: true, automations: 0 });
  assert.deepEqual(
    made.record.filter(([method]) => method === 'POST').map(([, apiPath]) => apiPath),
    ['/api/session/ses_kid/interrupt', '/api/session/ses_gone/interrupt'],
  );
  assert.deepEqual([...world.active], ['ses_other']);
  // In the state folder its launch script said, which the app keeps for it.
  const kept = makeTools(t, { answer: opencodeAnswers(openCodeWorld()) });
  const { session } = launch(kept);
  kept.prepared[0].deps.connect('/Users/demo/state');
  kept.tools.exited(session);
  assert.deepEqual(await meanwhile(kept, kept.tools.stopEnded('ses_new', APP)), { stopped: true, automations: 0 });
  assert.deepEqual(
    kept.services.map((service) => service.stateHome),
    ['/Users/demo/state'],
  );
  // Its subagent that is another open session of the app is spared.
  const spared = openCodeWorld({ active: new Set(['ses_started']), parents: { ses_started: 'ses_gone' } });
  const withChild = makeTools(t, { answer: opencodeAnswers(spared) });
  launch(withChild, { key: 'child', launchId: 'ses_started' });
  assert.deepEqual(await meanwhile(withChild, withChild.tools.stopEnded('ses_gone', APP)), { stopped: true, automations: 0 });
  assert.deepEqual([...spared.active], ['ses_started']);
  // No service of 2.4.1 or newer, Windows, an id that is not OpenCode's: today's answer (null).
  const none = makeTools(t, { discovered: () => false });
  assert.equal(none.tools.stopEnded('ses_gone', APP), null);
  const old = makeTools(t, { version: '2.4.0' });
  assert.equal(await meanwhile(old, old.tools.stopEnded('ses_gone', APP)), null);
  assert.equal(old.services[0].discoveries, 1, 'it was asked its version');
  assert.equal(makeTools(t, { platform: 'win32' }).tools.stopEnded('ses_gone', APP), null);
  assert.equal(makeTools(t).tools.stopEnded('old-session', APP), null);
  // A service that does not answer: not confirmed.
  const down = makeTools(t, { registered: () => true, discovered: () => false, reason: 'unreachable' });
  assert.deepEqual(await meanwhile(down, down.tools.stopEnded('ses_gone', APP)), { stopped: false, automations: 'not checked' });
});
