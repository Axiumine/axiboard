// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// opencode-sessions.ts: a session's state with its subagents, stop, and the wakes of a squad.
const srcPaths = require('../testing/paths');
const { fakeService, FOLDER, modelInfo, sessionInfo, fakeOpencode, fakeTimers } = require('./helpers/opencode-sessions-rig');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createOpencodeSessions, newMessageId } = require(srcPaths.file('opencode-sessions'));

const withFamily = (service, family) => {
  for (const [id, parentID] of family) service.state.sessions[id] = sessionInfo(id, parentID);
};

test("a session's state counts its subagents: their work, a permission or a question they wait for", async () => {
  const service = fakeOpencode();
  withFamily(service, [
    ['ses_main', null],
    ['ses_child', 'ses_main'],
    ['ses_grand', 'ses_child'],
    ['ses_other', null],
  ]);
  const sessions = createOpencodeSessions({ service, timers: fakeTimers() });
  const stateOf = () => sessions.state('ses_main', FOLDER);
  assert.equal(await stateOf(), 'idle');
  service.state.active.add('ses_other');
  service.state.permissions = [{ id: 'per_1', sessionID: 'ses_other', action: 'bash', resources: ['ls'] }];
  assert.equal(await stateOf(), 'idle', "another session's work and questions are not this one's");
  service.state.active.add('ses_grand');
  assert.equal(await stateOf(), 'working', 'a subagent of a subagent at work');
  service.state.permissions.push({ id: 'per_2', sessionID: 'ses_grand', action: 'edit', resources: ['a.js'] });
  assert.equal(await stateOf(), 'waiting', 'its permission');
  service.state.permissions = [];
  service.state.forms = [{ id: 'frm_1', sessionID: 'ses_child', title: 'Questions', metadata: { kind: 'question' }, fields: [] }];
  assert.equal(await stateOf(), 'waiting', 'its question');
  service.state.forms = [];
  service.state.active = new Set(['ses_main']);
  assert.equal(await stateOf(), 'working');
  // The folder is named where OpenCode takes one, and only there.
  const named = service.requests.filter((request) => request.directory !== undefined).map((request) => request.path.split('?')[0]);
  assert.deepEqual([...new Set(named)].sort(), ['/api/form', '/api/permission/request']);
  // OpenCode answers those two for the folder named, only: a subagent waiting there is not seen from another folder.
  service.state.active = new Set(['ses_grand']);
  service.state.permissions = [{ id: 'per_3', sessionID: 'ses_grand', action: 'shell', resources: ['ls'] }];
  assert.equal(await sessions.state('ses_main', FOLDER), 'waiting');
  assert.equal(await sessions.state('ses_main', '/Users/demo/elsewhere'), 'working', 'never idle: it is in the active list while it waits');
});

test('an API error is unknown, never idle', async () => {
  const failures = {
    'the active sessions': { 'GET /api/session/active': { status: 500, body: null } },
    'no answer': { 'GET /api/session/active': { status: 0, body: null } },
    'an answer that is not one': { 'GET /api/session/active': { status: 200, body: { data: [] } } },
    'the parent of a running session': { 'GET /api/session/ses_child': { status: 500, body: null } },
    "a parent's answer that is not one": { 'GET /api/session/ses_child': { status: 200, body: { data: { id: 'ses_other' } } } },
    'the permissions': { 'GET /api/permission/request': { status: 401, body: null } },
    'the questions': { 'GET /api/form': { status: 0, body: null } },
  };
  for (const [name, answers] of Object.entries(failures)) {
    const service = fakeOpencode({ answers });
    withFamily(service, [
      ['ses_main', null],
      ['ses_child', 'ses_main'],
    ]);
    service.state.active.add('ses_child');
    assert.equal(await createOpencodeSessions({ service, timers: fakeTimers() }).state('ses_main', FOLDER), 'unknown', name);
  }
  assert.equal(await createOpencodeSessions({ service: fakeOpencode(), timers: fakeTimers() }).state('../x', FOLDER), 'unknown');
});

test('subagents are found from what runs, up their parents: a long history costs nothing, loops and long chains end', async () => {
  const service = fakeOpencode();
  // 250 subagents in the session's history, none of them running: idle, with three requests.
  withFamily(service, [['ses_main', null], ...Array.from({ length: 250 }, (_, i) => [`ses_old${i}`, 'ses_main'])]);
  const sessions = createOpencodeSessions({ service, timers: fakeTimers() });
  assert.equal(await sessions.state('ses_main', FOLDER), 'idle');
  assert.equal(service.requests.length, 3, 'the active list, the permissions, the questions');
  // One of them runs again, deep down: found by going up from it.
  withFamily(service, [
    ['ses_a', 'ses_old7'],
    ['ses_b', 'ses_a'],
  ]);
  service.state.active = new Set(['ses_b', 'ses_elsewhere']);
  withFamily(service, [['ses_elsewhere', null]]);
  assert.equal(await sessions.state('ses_main', FOLDER), 'working');
  // Parents that go round without reaching the session, and one that is gone: not its.
  withFamily(service, [
    ['ses_x', 'ses_y'],
    ['ses_y', 'ses_x'],
  ]);
  service.state.active = new Set(['ses_x', 'ses_gone']);
  assert.equal(await sessions.state('ses_main', FOLDER), 'idle');
  // A chain deeper than any OpenCode makes, or more sessions running than it could: it cannot be told.
  const chain = Array.from({ length: 30 }, (_, i) => [`ses_d${i}`, i ? `ses_d${i - 1}` : 'ses_main']);
  withFamily(service, chain);
  service.state.active = new Set(['ses_d29']);
  assert.equal(await sessions.state('ses_main', FOLDER), 'unknown');
  service.state.active = new Set(Array.from({ length: 201 }, (_, i) => `ses_r${i}`));
  assert.equal(await sessions.state('ses_main', FOLDER), 'unknown');
  assert.equal((await sessions.stop('ses_main', FOLDER)).stopped, false);
});

test('stop reaches every subagent: the deepest first, then the session, and checks that all are idle', async () => {
  const service = fakeOpencode();
  withFamily(service, [
    ['ses_main', null],
    ['ses_child', 'ses_main'],
    ['ses_grand', 'ses_child'],
    ['ses_idle', 'ses_main'],
    ['ses_other', null],
  ]);
  service.state.active = new Set(['ses_main', 'ses_child', 'ses_grand', 'ses_other']);
  service.state.automations = [
    { id: 'aut_1', sessionID: 'ses_main', status: 'active' },
    { id: 'aut_2', sessionID: 'ses_grand', status: 'active' },
    { id: 'aut_3', sessionID: 'ses_main', status: 'paused' },
    { id: 'aut_4', sessionID: 'ses_other', status: 'active' },
    { id: 'aut_5', status: 'active' },
  ];
  const sessions = createOpencodeSessions({ service, timers: fakeTimers() });
  assert.deepEqual(await sessions.stop('ses_main', FOLDER), { stopped: true, automations: 2 });
  const interrupts = service.requests.filter((r) => r.path.endsWith('/interrupt')).map((r) => r.path.split('/')[3]);
  assert.deepEqual(interrupts, ['ses_grand', 'ses_child', 'ses_main']);
  assert.deepEqual([...service.state.active], ['ses_other'], 'another session goes on');
  // Nothing deleted, nothing but reading and interrupting.
  assert.deepEqual([...new Set(service.requests.map((r) => `${r.method} ${r.path.split('?')[0].replace(/ses_\w+/, ':id')}`))].sort(), ['GET /api/experimental/automation', 'GET /api/session/:id', 'GET /api/session/active', 'POST /api/session/:id/interrupt']);
  assert.equal(service.requests.find((r) => r.path.startsWith('/api/experimental/automation')).path, `/api/experimental/automation?directory=${encodeURIComponent(FOLDER)}`);
});

test('stop checks again after a subagent wakes its session, and a limited number of times', async () => {
  // The child's end wakes its parent once: the parent is interrupted again.
  const service = fakeOpencode();
  withFamily(service, [
    ['ses_main', null],
    ['ses_child', 'ses_main'],
  ]);
  service.state.active = new Set(['ses_child']);
  let woken = 0;
  service.state.onInterrupt = (id, state) => {
    if (id === 'ses_child' && !woken++) state.active.add('ses_main');
  };
  const sessions = createOpencodeSessions({ service, timers: fakeTimers() });
  assert.deepEqual(await sessions.stop('ses_main', FOLDER), { stopped: true, automations: 0 });
  assert.deepEqual(
    service.requests.filter((r) => r.path.endsWith('/interrupt')).map((r) => r.path.split('/')[3]),
    ['ses_child', 'ses_main'],
  );
  // It wakes after a quiet moment: one more check sees it.
  const late = fakeOpencode();
  withFamily(late, [
    ['ses_main', null],
    ['ses_child', 'ses_main'],
  ]);
  late.state.active = new Set(['ses_child']);
  let checks = 0;
  late.state.answers['GET /api/session/active'] = (state) => {
    checks += 1;
    if (checks === 3) state.active.add('ses_main'); // after the child's interrupt and a first quiet check
    return { status: 200, body: { data: Object.fromEntries([...state.active].map((id) => [id, { type: 'running' }])) } };
  };
  assert.deepEqual(await createOpencodeSessions({ service: late, timers: fakeTimers() }).stop('ses_main', FOLDER), { stopped: true, automations: 0 });
  assert.deepEqual(
    late.requests.filter((r) => r.path.endsWith('/interrupt')).map((r) => r.path.split('/')[3]),
    ['ses_child', 'ses_main'],
  );
  // Always busy again: after its rounds, it says it could not confirm.
  const stubborn = fakeOpencode({ onInterrupt: (id, state) => state.active.add(id) });
  withFamily(stubborn, [['ses_main', null]]);
  stubborn.state.active.add('ses_main');
  const timers = fakeTimers();
  assert.deepEqual(await createOpencodeSessions({ service: stubborn, timers }).stop('ses_main', FOLDER), { stopped: false, automations: 0 });
  const tries = stubborn.requests.filter((r) => r.path.endsWith('/interrupt')).length;
  assert.ok(tries >= 2 && tries <= 10, `${tries} interrupts`);
  assert.ok(timers.at < 30_000, `${timers.at} ms`);
});

test('stop says when it cannot confirm, and counts the automations only when it could read them', async () => {
  const cases = {
    'the active sessions cannot be read': [{ 'GET /api/session/active': { status: 500, body: null } }, 'not checked'],
    "a running session's parent cannot be read": [{ 'GET /api/session/ses_kid': { status: 0, body: null } }, 'not checked'],
    'an interrupt fails': [{ 'POST /api/session/ses_main/interrupt': { status: 500, body: null } }, 0],
  };
  for (const [name, [answers, automations]] of Object.entries(cases)) {
    const service = fakeOpencode({ answers });
    withFamily(service, [
      ['ses_main', null],
      ['ses_kid', 'ses_main'],
    ]);
    service.state.active = new Set(['ses_main', 'ses_kid']);
    assert.deepEqual(await createOpencodeSessions({ service, timers: fakeTimers() }).stop('ses_main', FOLDER), { stopped: false, automations }, name);
  }
  // A session that is gone by then is not running.
  const gone = fakeOpencode({ answers: { 'POST /api/session/ses_main/interrupt': { status: 404, body: null } } });
  gone.state.answers['GET /api/session/active'] = () => ({ status: 200, body: { data: gone.requests.some((r) => r.method === 'POST') ? {} : { ses_main: { type: 'running' } } } });
  assert.equal((await createOpencodeSessions({ service: gone, timers: fakeTimers() }).stop('ses_main', FOLDER)).stopped, true);
  for (const failure of [
    { status: 403, body: null },
    { status: 0, body: null },
    { status: 200, body: { data: null } },
  ]) {
    const service = fakeOpencode({ answers: { 'GET /api/experimental/automation': failure } });
    assert.deepEqual(await createOpencodeSessions({ service, timers: fakeTimers() }).stop('ses_main', FOLDER), { stopped: true, automations: 'not checked' });
  }
  const idle = fakeOpencode();
  assert.deepEqual(await createOpencodeSessions({ service: idle, timers: fakeTimers() }).stop('ses_main', FOLDER), { stopped: true, automations: 0 });
  assert.equal(idle.requests.filter((r) => r.method === 'POST').length, 0, 'an idle session is not interrupted');
});

test('stop never stops a session that Axiboard started, nor what it started', async () => {
  const service = fakeOpencode();
  withFamily(service, [
    ['ses_main', null],
    ['ses_child', 'ses_main'],
    ['ses_started', 'ses_main'],
    ['ses_under', 'ses_started'],
  ]);
  service.state.active = new Set(['ses_main', 'ses_child', 'ses_started', 'ses_under']);
  const sessions = createOpencodeSessions({ service, timers: fakeTimers() });
  assert.deepEqual(await sessions.stop('ses_main', FOLDER, { spare: (id) => id === 'ses_started' }), { stopped: true, automations: 0 });
  assert.deepEqual([...service.state.active].sort(), ['ses_started', 'ses_under']);
});

test('stop ends at once when it is told to, and asks nothing more', async () => {
  const service = fakeOpencode();
  withFamily(service, [['ses_main', null]]);
  service.state.active.add('ses_main');
  service.state.onInterrupt = (id, state) => state.active.add(id); // it never stops
  const controller = new AbortController();
  service.state.answers['POST /api/session/ses_main/interrupt'] = (state, { signal }) => {
    assert.equal(signal, controller.signal, 'every request has the signal');
    controller.abort();
    return { status: 200, body: { interrupted: true } };
  };
  const timers = fakeTimers();
  assert.deepEqual(await createOpencodeSessions({ service, timers }).stop('ses_main', FOLDER, { signal: controller.signal }), { stopped: false, automations: 'not checked' });
  assert.equal(service.requests.at(-1).path, '/api/session/ses_main/interrupt', 'nothing after it');
  assert.equal(timers.at, 0, 'no wait once it was told to end');
});

test("a wrong model's sentence names the provider asked for first, then the user's other providers, then OpenCode's own models", async () => {
  const free = Array.from({ length: 11 }, (_, i) => modelInfo('opencode', `free-${i}`));
  const own = Array.from({ length: 12 }, (_, i) => modelInfo('acme', `m${i}`));
  const other = [modelInfo('fake', 'fake'), modelInfo('fake', 'fake2')];
  const service = fakeOpencode({ models: [...free, ...other, ...own] });
  const result = await createOpencodeSessions({ service, timers: fakeTimers() }).choose({ id: 'ses_new', directory: FOLDER, isNew: true, model: 'acme/nope', waitMs: 0 });
  const names = [...own.map((m) => `acme/${m.id}`), 'fake/fake', 'fake/fake2', ...free.map((m) => `opencode/${m.id}`)].slice(0, 20);
  assert.equal(result.refusal, `OpenCode has no model named "acme/nope" for this folder. Available: ${names.join(', ')}.`);
});

// --- The wake line of a squad's message (design 8, parity report 6.3) ---

test("a wake is a message sent with its own id, to the session's route, which names no folder", async () => {
  const service = fakeService(() => ({ status: 200, body: { data: { id: 'msg_a', type: 'user', payload: { text: 'Wake' }, delivery: 'steer' } } }));
  const sessions = createOpencodeSessions({ service });
  assert.equal(await sessions.prompt('ses_a', '/Users/demo/app', 'Wake', 'msg_a'), 'sent');
  assert.deepEqual(service.requests, [{ method: 'POST', path: '/api/session/ses_a/prompt', body: { id: 'msg_a', text: 'Wake' } }]);
});

test('a wake that the service refuses failed; one whose answer did not come, or was an error of the service, is unknown', async () => {
  for (const [status, expected] of [
    [204, 'sent'],
    [400, 'failed'],
    [404, 'failed'],
    [409, 'failed'],
    [0, 'unknown'],
    [500, 'unknown'],
    [503, 'unknown'],
  ]) {
    const sessions = createOpencodeSessions({ service: fakeService(() => ({ status, body: null })) });
    assert.equal(await sessions.prompt('ses_a', '/Users/demo/app', 'Wake', 'msg_a'), expected, String(status));
  }
});

test('a wake is looked for in the inbox, then among the messages: found, missing, or unknown when the service cannot say', async () => {
  const look = async (inbox, message) => {
    const service = fakeService((method, path) => (path.endsWith('/inbox') ? inbox : message));
    const result = await createOpencodeSessions({ service }).findPrompt('ses_a', '/Users/demo/app', 'msg_a');
    return [result, service.requests.map((request) => `${request.method} ${request.path}`)];
  };
  const inbox = (items) => ({ status: 200, body: { data: items } });
  const both = ['GET /api/session/ses_a/inbox', 'GET /api/session/ses_a/message/msg_a'];
  assert.deepEqual(await look(inbox([{ id: 'msg_b' }, { id: 'msg_a' }]), null), ['found', both.slice(0, 1)], 'still waiting to be read');
  assert.deepEqual(await look(inbox([]), { status: 200, body: { data: { id: 'msg_a' } } }), ['found', both], 'delivered');
  assert.deepEqual(await look(inbox([{ id: 'msg_b' }]), { status: 404, body: null }), ['missing', both]);
  for (const [inboxAnswer, messageAnswer] of [
    [
      { status: 0, body: null },
      { status: 404, body: null },
    ],
    [
      { status: 404, body: null },
      { status: 404, body: null },
    ],
    [
      { status: 200, body: { data: 'x' } },
      { status: 404, body: null },
    ],
    [inbox([]), { status: 0, body: null }],
    [inbox([]), { status: 500, body: null }],
  ]) {
    assert.equal((await look(inboxAnswer, messageAnswer))[0], 'unknown', JSON.stringify([inboxAnswer, messageAnswer]));
  }
});

test("an id that is not OpenCode's is never put in a path or a request", async () => {
  const service = fakeService();
  const sessions = createOpencodeSessions({ service });
  for (const [id, messageId] of [
    ['../x', 'msg_a'],
    ['ses_a', '../x'],
    ['ses_a', 'msg_a/b'],
    ['ses_a', ''],
    ['ses_a', 'ses_b'],
  ]) {
    assert.equal(await sessions.prompt(id, '/Users/demo/app', 'Wake', messageId), 'failed', `${id} ${messageId}`);
    assert.equal(await sessions.findPrompt(id, '/Users/demo/app', messageId), 'unknown', `${id} ${messageId}`);
  }
  assert.deepEqual(service.requests, []);
});

test("a wake's id has OpenCode's own form, so that it comes after the session's messages so far", () => {
  const ids = [newMessageId(1_796_215_992_109), newMessageId(1_796_215_992_109), newMessageId(1_796_215_992_110)];
  for (const id of ids) assert.match(id, /^msg_[0-9a-f]{12}[0-9A-Za-z]{14}$/);
  // OpenCode's: the time times 4096 plus a count within the millisecond, its last 48 bits, in hexadecimal.
  assert.equal(ids[0].slice(4, 16), ((1_796_215_992_109n * 4096n + 1n) % (1n << 48n)).toString(16).padStart(12, '0'));
  assert.deepEqual([...ids].sort(), ids, 'in the order they were made');
  assert.equal(new Set(ids).size, 3);
});
