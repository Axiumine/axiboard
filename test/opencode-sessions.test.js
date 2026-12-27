// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What Axiboard asks OpenCode's service about a session (opencode-sessions.js):
// it creates a new one in one request, and puts or takes away its instructions.
// The service is a fake that records each request.
const srcPaths = require('../testing/paths');
const { fakeService, FOLDER, modelInfo, sessionInfo, fakeOpencode, fakeTimers } = require('./helpers/opencode-sessions-rig');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createOpencodeSessions, INSTRUCTIONS_ENTRY } = require(srcPaths.file('opencode-sessions'));

// As OpenCode 2.4.1 and 2.4.3 answer (the trial's logs): the session inside `data`, the effort inside its model, and
// "default" for an effort that was not asked for, or that was put anywhere else.
const echoed = (method, path, { body }) => ({
  status: 200,
  body: {
    data: {
      id: body?.id,
      projectID: '98323f3e',
      cost: 0,
      location: body?.location,
      ...(body?.model && { model: { id: body.model.id, providerID: body.model.providerID, variant: body.model.variant ?? 'default' } }),
    },
  },
});

test('a new session is created with one POST, with its id and folder, and the answer is checked', async () => {
  const service = fakeService(echoed);
  const sessions = createOpencodeSessions({ service });
  assert.deepEqual(await sessions.create({ id: 'ses_a', directory: '/Users/demo/app' }), { ok: true });
  assert.deepEqual(service.requests, [
    {
      method: 'POST',
      path: '/api/session',
      directory: '/Users/demo/app',
      signal: undefined,
      body: { id: 'ses_a', location: { directory: '/Users/demo/app' } },
    },
  ]);
});

test('the model and its effort go in the same POST, the effort inside the model; the model is split at its first slash only', async () => {
  const service = fakeService(echoed);
  const sessions = createOpencodeSessions({ service });
  assert.deepEqual(await sessions.create({ id: 'ses_a', directory: '/Users/demo/app', model: 'openrouter/meta/llama-3', variant: 'high' }), { ok: true });
  assert.deepEqual(await sessions.create({ id: 'ses_b', directory: '/Users/demo/app', model: 'p/m' }), { ok: true });
  assert.deepEqual(
    service.requests.map((request) => request.body),
    [
      { id: 'ses_a', location: { directory: '/Users/demo/app' }, model: { providerID: 'openrouter', id: 'meta/llama-3', variant: 'high' } },
      { id: 'ses_b', location: { directory: '/Users/demo/app' }, model: { providerID: 'p', id: 'm' } },
    ],
  );
});

test('an effort without its model is a clear error, and nothing is sent', async () => {
  const service = fakeService(echoed);
  const result = await createOpencodeSessions({ service }).create({ id: 'ses_a', directory: '/Users/demo/app', variant: 'high' });
  assert.deepEqual(result, { ok: false, error: 'The effort needs its model, as "provider/model".' });
  assert.deepEqual(service.requests, []);
});

test('a creation that fails, or whose answer is not the session asked for, is a failure', async () => {
  const cases = {
    'another status': () => ({ status: 500, body: null }),
    'no service': () => ({ status: 0, body: null }),
    'another id': () => ({ status: 200, body: { data: { id: 'ses_other' } } }),
    'another model': (_m, _p, { body }) => ({ status: 200, body: { data: { id: body.id, model: { providerID: 'x', id: 'y', variant: body.model.variant } } } }),
    'the effort it gives when it ignores the one asked for': (_m, _p, { body }) => ({ status: 200, body: { data: { id: body.id, model: { ...body.model, variant: 'default' } } } }),
    'the session not inside data': (_m, _p, { body }) => ({ status: 200, body: { id: body.id, model: body.model } }),
    'no body': () => ({ status: 200, body: null }),
  };
  for (const [name, answer] of Object.entries(cases)) {
    const service = fakeService(answer);
    const result = await createOpencodeSessions({ service }).create({ id: 'ses_a', directory: '/Users/demo/app', model: 'p/m', variant: 'high' });
    assert.equal(result.ok, false, name);
    assert.equal(typeof result.error, 'string', name);
    assert.equal(service.requests.length, 1, `${name}: one request, never another`);
  }
});

test("the instructions are the session's entry, put with PUT and taken away with DELETE", async () => {
  assert.equal(INSTRUCTIONS_ENTRY, 'axiboard');
  const service = fakeService((method) => ({ status: method === 'PUT' ? 204 : 204, body: null }));
  const sessions = createOpencodeSessions({ service });
  assert.deepEqual(await sessions.setInstructions('ses_a', '/Users/demo/app', 'Use the tools.'), { ok: true });
  assert.deepEqual(await sessions.setInstructions('ses_a', '/Users/demo/app', null), { ok: true });
  assert.deepEqual(
    service.requests.map(({ method, path, directory, body }) => [method, path, directory, body]),
    [
      ['PUT', '/api/experimental/session/ses_a/instructions/entries/axiboard', '/Users/demo/app', { value: 'Use the tools.' }],
      ['DELETE', '/api/experimental/session/ses_a/instructions/entries/axiboard', '/Users/demo/app', undefined],
    ],
  );
});

test('instructions for a session that is not there fail; taking away ones that are not there does not', async () => {
  const sessions = createOpencodeSessions({ service: fakeService(() => ({ status: 404, body: null })) });
  assert.equal((await sessions.setInstructions('ses_a', '/Users/demo/app', 'text')).ok, false);
  assert.deepEqual(await sessions.setInstructions('ses_a', '/Users/demo/app', null), { ok: true });
  const down = createOpencodeSessions({ service: fakeService(() => ({ status: 0, body: null })) });
  assert.equal((await down.setInstructions('ses_a', '/Users/demo/app', null)).ok, false);
});

test('an id that is not an OpenCode one is never put in a path', async () => {
  const service = fakeService();
  const sessions = createOpencodeSessions({ service });
  for (const id of ['../x', 'ses_a/b', '', 'ses_a?x=1']) {
    assert.equal((await sessions.setInstructions(id, '/Users/demo/app', 'text')).ok, false, id);
    assert.equal((await sessions.create({ id, directory: '/Users/demo/app' })).ok, false, id);
  }
  assert.deepEqual(service.requests, []);
});

test('a model that is not "provider/model", or a value that is not a word, is a clear error and nothing is sent', async () => {
  const service = fakeService(echoed);
  const sessions = createOpencodeSessions({ service });
  for (const [model, variant] of [
    ['gpt-4', undefined],
    ['/m', undefined],
    ['p/', undefined],
    [42, undefined],
    [{}, undefined],
    [['p/m'], undefined],
    ['p/m', 7],
    ['p/m', {}],
  ]) {
    const result = await sessions.create({ id: 'ses_a', directory: '/Users/demo/app', model, variant });
    assert.deepEqual(result.ok, false, JSON.stringify([model, variant]));
    assert.match(result.error, /^The model must be "provider\/model"|^The effort must be a name/, JSON.stringify([model, variant]));
  }
  assert.deepEqual(service.requests, []);
});

test('the models of a folder come with their efforts, from one request that names the folder; a disabled model is not one', async () => {
  const service = fakeOpencode({ models: [modelInfo('fake', 'fake', ['low', 'high']), modelInfo('openrouter', 'meta/llama-3'), modelInfo('fake', 'off', [], { enabled: false })] });
  const sessions = createOpencodeSessions({ service, timers: fakeTimers() });
  assert.deepEqual(await sessions.models(FOLDER), [
    { id: 'fake/fake', variants: ['low', 'high'] },
    { id: 'openrouter/meta/llama-3', variants: [] },
  ]);
  assert.deepEqual(
    service.requests.map(({ method, path, directory }) => [method, path, directory]),
    [['GET', '/api/model', FOLDER]],
  );
  for (const failure of [
    { status: 500, body: null },
    { status: 0, body: null },
    { status: 200, body: { data: 'x' } },
    { status: 200, body: [] },
  ]) {
    service.state.answers['GET /api/model'] = failure;
    assert.equal(await sessions.models(FOLDER), null, JSON.stringify(failure));
  }
});

test('model and effort: the model alone, the effort alone, both or neither; a model id may have more slashes', async () => {
  const service = fakeOpencode({ models: [modelInfo('fake', 'fake', ['low', 'high']), modelInfo('openrouter', 'meta/llama-3', ['max'])] });
  service.state.sessions.ses_old = sessionInfo('ses_old', null, { providerID: 'openrouter', id: 'meta/llama-3', variant: 'default' });
  const sessions = createOpencodeSessions({ service, timers: fakeTimers() });
  const choose = (input) => sessions.choose({ directory: FOLDER, ...input });
  assert.deepEqual(await choose({ id: 'ses_new', isNew: true, model: 'fake/fake' }), { ok: true, model: 'fake/fake', variant: undefined });
  assert.deepEqual(await choose({ id: 'ses_new', isNew: true, model: 'openrouter/meta/llama-3', variant: 'max' }), { ok: true, model: 'openrouter/meta/llama-3', variant: 'max' });
  // The effort alone: of the folder's model for a new session, and of the session's own for one that is resumed.
  assert.deepEqual(await choose({ id: 'ses_new', isNew: true, variant: 'high' }), { ok: true, model: 'fake/fake', variant: 'high' });
  assert.deepEqual(await choose({ id: 'ses_old', isNew: false, variant: 'max' }), { ok: true, model: 'openrouter/meta/llama-3', variant: 'max' });
  assert.deepEqual(await choose({ id: 'ses_new', isNew: true }), { ok: true, model: undefined, variant: undefined });
  assert.deepEqual(
    service.requests.filter((r) => r.method !== 'GET'),
    [],
    'nothing is created or changed',
  );
  // Without a model to take the effort's from, it is not set.
  service.state.defaultModel = null;
  const alone = await choose({ id: 'ses_new', isNew: true, variant: 'high' });
  assert.equal(alone.ok, false);
  assert.equal(alone.refusal, undefined, 'no model of the user was wrong');
});

test("a wrong name is the design's sentence with at most 20 names, and nothing is created or changed", async () => {
  const many = Array.from({ length: 25 }, (_, i) => modelInfo('fake', `m${i}`, i === 0 ? ['low', 'high'] : []));
  const service = fakeOpencode({ models: many });
  const sessions = createOpencodeSessions({ service, timers: fakeTimers() });
  const names = many
    .slice(0, 20)
    .map((m) => `fake/${m.id}`)
    .join(', ');
  assert.deepEqual(await sessions.choose({ id: 'ses_new', directory: FOLDER, isNew: true, model: 'fake/nope' }), { ok: false, error: 'the model is not in the list', refusal: `OpenCode has no model named "fake/nope" for this folder. Available: ${names}.` });
  assert.deepEqual(await sessions.choose({ id: 'ses_new', directory: FOLDER, isNew: true, model: 'fake/m0', variant: 'max' }), { ok: false, error: 'the effort is not in the list', refusal: 'The model "fake/m0" has no effort named "max". Available: low, high.' });
  assert.deepEqual(await sessions.choose({ id: 'ses_new', directory: FOLDER, isNew: true, model: 'fake/m1', variant: 'max' }), { ok: false, error: 'the effort is not in the list', refusal: 'The model "fake/m1" has no effort named "max". Available: none.' });
  assert.deepEqual(
    service.requests.filter((r) => r.method !== 'GET'),
    [],
  );
  // A name that is not one is said before any request.
  const before = service.requests.length;
  assert.equal((await sessions.choose({ id: 'ses_new', directory: FOLDER, isNew: true, model: 'gpt-4' })).refusal, 'The model must be "provider/model".');
  assert.equal(service.requests.length, before);
});

test('right after a start the list may be short: it is asked again for a limited time', async () => {
  const service = fakeOpencode({ modelsFrom: 2 }); // the first two lists have only fake/fake
  const timers = fakeTimers();
  const sessions = createOpencodeSessions({ service, timers });
  assert.deepEqual(await sessions.choose({ id: 'ses_new', directory: FOLDER, isNew: true, model: 'fake/fake2', variant: 'deep' }), { ok: true, model: 'fake/fake2', variant: 'deep' });
  assert.equal(service.requests.filter((r) => r.path === '/api/model').length, 3);
  // Never there: the time given, and then the sentence.
  const never = fakeOpencode({ modelsFrom: Infinity });
  const clock = fakeTimers();
  const result = await createOpencodeSessions({ service: never, timers: clock }).choose({ id: 'ses_new', directory: FOLDER, isNew: true, model: 'fake/fake2', waitMs: 3000 });
  assert.match(result.refusal, /^OpenCode has no model named "fake\/fake2" for this folder\. Available: fake\/fake\.$/);
  assert.ok(clock.at >= 3000 && clock.at < 3500, `${clock.at} ms`);
  // A service that does not answer: not a refusal, the model is just not set.
  const down = fakeOpencode({ answers: { 'GET /api/model': { status: 503, body: null } } });
  const failed = await createOpencodeSessions({ service: down, timers: fakeTimers() }).choose({ id: 'ses_new', directory: FOLDER, isNew: true, model: 'fake/fake' });
  assert.deepEqual([failed.ok, failed.refusal], [false, undefined]);
});

test("a resumed session's model is set with one POST, and read back", async () => {
  const service = fakeOpencode();
  service.state.sessions.ses_old = sessionInfo('ses_old', null, { providerID: 'fake', id: 'fake', variant: 'default' });
  const sessions = createOpencodeSessions({ service, timers: fakeTimers() });
  assert.deepEqual(await sessions.setModel('ses_old', FOLDER, { model: 'fake/fake2', variant: 'deep' }), { ok: true });
  assert.deepEqual(
    service.requests.map(({ method, path, body }) => [method, path, body]),
    [
      ['POST', '/api/session/ses_old/model', { model: { providerID: 'fake', id: 'fake2', variant: 'deep' } }],
      ['GET', '/api/session/ses_old', undefined],
    ],
  );
  assert.deepEqual(await sessions.setModel('ses_old', FOLDER, { model: 'openrouter/meta/llama-3' }), { ok: true });
  assert.deepEqual(service.requests.at(-2).body, { model: { providerID: 'openrouter', id: 'meta/llama-3' } });
  // Not set as asked: OpenCode's answer, or what it then has.
  for (const [name, answers] of Object.entries({
    'another status': { 'POST /api/session/ses_old/model': { status: 400, body: null } },
    'no service': { 'POST /api/session/ses_old/model': { status: 0, body: null } },
    'another model afterwards': { 'GET /api/session/ses_old': { status: 200, body: { data: sessionInfo('ses_old', null, { providerID: 'fake', id: 'fake', variant: 'default' }) } } },
    'no answer to the reading': { 'GET /api/session/ses_old': { status: 0, body: null } },
  })) {
    const other = fakeOpencode({ answers });
    other.state.sessions.ses_old = sessionInfo('ses_old', null, { providerID: 'fake', id: 'fake' });
    assert.equal((await createOpencodeSessions({ service: other, timers: fakeTimers() }).setModel('ses_old', FOLDER, { model: 'fake/fake2', variant: 'deep' })).ok, false, name);
  }
  const untouched = fakeOpencode();
  for (const [id, choice] of [
    ['../x', { model: 'p/m' }],
    ['ses_old', { model: 'gpt-4' }],
    ['ses_old', {}],
  ]) {
    assert.equal((await createOpencodeSessions({ service: untouched, timers: fakeTimers() }).setModel(id, FOLDER, choice)).ok, false, JSON.stringify(choice));
  }
  assert.deepEqual(untouched.requests, []);
});
