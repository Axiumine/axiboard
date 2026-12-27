// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// openrouter-models.ts: the list of OpenRouter's models over a copy of the real answer (test/fixtures/openrouter-models.json),
// a fake fetch (no network) and a copy kept in a temporary folder.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createOpenRouterModels, modelsOf } = require(srcPaths.file('factory/openrouter-models'));
const FIXTURE = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'openrouter-models.json'), 'utf8'));
const HOUR = 60 * 60 * 1000;
const NOW = Date.parse('2026-12-18T12:00:00Z');

const byId = (models) => Object.fromEntries(models.map((model) => [model.id, model]));

test('the free rule: an id ending in :free with both prices at 0 and no price per request', () => {
  const models = byId(modelsOf(FIXTURE));
  assert.equal(models['z-ai/glm-5.3:free'].free, true);
  assert.equal(models['scaledown/toolcall-fast:free'].free, true);
  assert.equal(models['mistralai/mistral-5-flash'].free, false);
  const raw = (id, pricing) => ({ id, pricing, architecture: { output_modalities: ['text'] } });
  const free = (entry) => modelsOf({ data: [entry] })[0].free;
  assert.equal(free(raw('a/b:free', { prompt: '0', completion: '0' })), true);
  assert.equal(free(raw('a/b', { prompt: '0', completion: '0' })), false);
  assert.equal(free(raw('a/b:free', { prompt: '0', completion: '0', request: '0.1' })), false);
  assert.equal(free(raw('a/b:free', { prompt: '0', completion: '0', request: '0' })), true);
  assert.equal(free(raw('a/b:free', { prompt: '0.000001', completion: '0' })), false);
});

test('prices are dollars per million tokens, and null when they are not a plain number', () => {
  const models = byId(modelsOf(FIXTURE));
  assert.equal(models['mistralai/mistral-5-flash'].promptUsd, 0.084);
  assert.equal(models['mistralai/mistral-5-flash'].completionUsd, 0.24);
  assert.equal(models['z-ai/glm-5.3:free'].promptUsd, 0);
  const odd = modelsOf({ data: [{ id: 'a/b', pricing: { prompt: 'cheap', completion: null } }, { id: 'a/c' }] });
  assert.deepEqual(
    odd.map((model) => [model.promptUsd, model.completionUsd]),
    [
      [null, null],
      [null, null],
    ],
  );
});

test('routers (a negative price) and models with no text output are left out; the music model with a price per request is not free and has no tools', () => {
  const ids = modelsOf(FIXTURE).map((model) => model.id);
  assert.ok(!ids.includes('openrouter/auto'));
  const lyria = modelsOf({ data: [{ id: 'a/m:free', pricing: { prompt: '0', completion: '0' }, architecture: { output_modalities: ['audio'] } }] });
  assert.deepEqual(lyria, []);
  assert.equal(modelsOf({ data: [{ id: 'a/neg', pricing: { prompt: '1', completion: '-1' } }] }).length, 0);
  const fixtureLyria = byId(modelsOf(FIXTURE))['google/lyria-4'];
  assert.equal(fixtureLyria.free, false);
  assert.equal(fixtureLyria.tools, false);
});

test('an alias is left out when its model is in the list, and kept once when it is not', () => {
  const ids = modelsOf(FIXTURE).map((model) => model.id);
  assert.ok(!ids.includes('~recursive/flint-latest:free'));
  assert.ok(ids.includes('recursive/flint-v1.1:free'));
  assert.ok(!ids.includes('~z-ai/glm-latest:free'));
  assert.ok(ids.includes('~google/gemini-neon-latest'));
  const twice = modelsOf({ data: [{ id: '~x/y-latest', alias_target: { slug: 'x/y-1' } }, { id: '~x/y-newest', alias_target: { slug: 'x/y-1' } }, { id: '~x/y-latest:free', alias_target: { slug: 'x/y-1' } }, { id: 'x/y-1:free' }] });
  assert.deepEqual(
    twice.map((model) => model.id),
    ['~x/y-latest', 'x/y-1:free'],
  );
});

test('what the settings need: tools and structured outputs from the supported parameters, the context, the expiry', () => {
  const models = byId(modelsOf(FIXTURE));
  const glm = models['z-ai/glm-5.3:free'];
  assert.deepEqual([glm.tools, glm.structuredOutputs, typeof glm.contextLength], [true, true, 'number']);
  assert.equal(models['scaledown/toolcall-fast:free'].structuredOutputs, false);
  assert.equal(models['juice/juice-1'].tools, false);
  assert.equal(models['thinkingmachines/inkling-small'].expiresAt, '2026-12-24');
  assert.equal('expiresAt' in glm, false);
  assert.deepEqual(Object.keys(glm).sort(), ['completionUsd', 'contextLength', 'free', 'id', 'name', 'promptUsd', 'structuredOutputs', 'tools']);
  const bare = modelsOf({ data: [{ id: 'a/b', name: '', context_length: 0, expiration_date: '', supported_parameters: 'tools' }] })[0];
  assert.deepEqual([bare.name, bare.contextLength, bare.tools, 'expiresAt' in bare], ['a/b', null, false, false]);
});

test('an answer that is not a list, and entries that are not models, give nothing', () => {
  assert.deepEqual(modelsOf(null), []);
  assert.deepEqual(modelsOf({ data: 'x' }), []);
  assert.deepEqual(modelsOf({ data: [null, 3, { id: '' }, { id: 5 }, []] }), []);
});

/** A service over a temporary folder and a scripted fetch (an answer, a function or an Error per call). */
function setup({ answers = [], at = NOW, copy } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-models-'));
  const file = path.join(dir, 'factory', 'openrouter-models.json');
  if (copy !== undefined) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof copy === 'string' ? copy : JSON.stringify(copy));
  }
  const clock = { t: at };
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    const next = answers[Math.min(calls.length, answers.length) - 1];
    const answer = typeof next === 'function' ? await next(init) : next;
    if (answer instanceof Error) throw answer;
    return answer;
  };
  const service = createOpenRouterModels({ fetch, file, now: () => clock.t });
  return { service, calls, clock, file, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}
const ok = (body) => ({ ok: true, status: 200, json: async () => body });

test('the first read asks OpenRouter without a key, keeps only the fields it needs, and writes the copy', async () => {
  const { service, calls, file, cleanup } = setup({ answers: [ok(FIXTURE)] });
  try {
    const got = await service.list({});
    assert.equal(got.stale, false);
    assert.equal(got.readAt, new Date(NOW).toISOString());
    assert.equal(got.models.length, modelsOf(FIXTURE).length);
    assert.equal(calls[0].url, 'https://openrouter.ai/api/v1/models');
    assert.deepEqual(calls[0].init.headers, { accept: 'application/json' });
    const kept = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.deepEqual(Object.keys(kept).sort(), ['models', 'readAt']);
    assert.ok(!JSON.stringify(kept).includes('description'));
    assert.ok(fs.statSync(file).size < fs.statSync(path.join(__dirname, 'fixtures', 'openrouter-models.json')).size);
  } finally {
    cleanup();
  }
});

test('within the hour the copy is used and nothing is asked; after it, or on refresh, OpenRouter is asked again', async () => {
  const { service, calls, clock, cleanup } = setup({ answers: [ok(FIXTURE), ok(FIXTURE), ok(FIXTURE)] });
  try {
    await service.list({});
    clock.t += HOUR - 1000;
    const again = await service.list({});
    assert.equal(calls.length, 1);
    assert.equal(again.stale, false);
    clock.t += 2000;
    await service.list({});
    assert.equal(calls.length, 2);
    await service.list({ refresh: true });
    assert.equal(calls.length, 3);
    await service.list();
    assert.equal(calls.length, 3);
  } finally {
    cleanup();
  }
});

test('a model whose expiration date has passed is left out of what is given, even from a copy', async () => {
  const { service, clock, cleanup } = setup({ answers: [ok(FIXTURE)] });
  try {
    assert.ok((await service.list({})).models.some((model) => model.id === 'thinkingmachines/inkling-small'));
    clock.t = Date.parse('2026-12-25T00:00:00Z') - HOUR;
    const later = await service.list({});
    assert.ok(!later.models.some((model) => model.id === 'thinkingmachines/inkling-small'));
    assert.ok(later.models.some((model) => model.id === 'inclusionai/lingsante-3.1-air-vl'));
  } finally {
    cleanup();
  }
});

test('when reading fails the older copy is given with its date and marked stale; with no copy it is an error', async () => {
  const failures = [new Error('getaddrinfo ENOTFOUND'), { ok: false, status: 503, json: async () => ({}) }, ok({ data: [] }), ok({ nonsense: true }), Object.assign(new Error('aborted'), { name: 'AbortError' })];
  for (const failure of failures) {
    const { service, clock, cleanup } = setup({ answers: [ok(FIXTURE), failure] });
    try {
      const first = await service.list({});
      clock.t += 5 * HOUR;
      const second = await service.list({});
      assert.equal(second.stale, true);
      assert.equal(second.readAt, first.readAt);
      assert.deepEqual(second.models, first.models);
    } finally {
      cleanup();
    }
  }
  const bare = setup({ answers: [new Error('offline')] });
  try {
    assert.deepEqual(await bare.service.list({}), { error: 'The model list could not be read: OpenRouter could not be reached (offline).' });
  } finally {
    bare.cleanup();
  }
  const slow = setup({ answers: [Object.assign(new Error('x'), { name: 'AbortError' })] });
  try {
    assert.match((await slow.service.list({})).error, /did not answer in time/);
  } finally {
    slow.cleanup();
  }
  const bad = setup({ answers: [{ ok: false, status: 500, json: async () => ({}) }] });
  try {
    assert.match((await bad.service.list({})).error, /OpenRouter answered 500/);
  } finally {
    bad.cleanup();
  }
  const empty = setup({ answers: [ok({ data: [] })] });
  try {
    assert.match((await empty.service.list({})).error, /no model in it/);
  } finally {
    empty.cleanup();
  }
});

test('a copy that is damaged is not trusted: it is asked again, and its bad entries are dropped', async () => {
  const good = { id: 'a/b', name: 'B', free: false, contextLength: 10, promptUsd: 1, completionUsd: null, tools: true, structuredOutputs: false, expiresAt: '2099-01-01' };
  const bad = [{ ...good, id: 5 }, { ...good, name: 5 }, { ...good, free: 'yes' }, { ...good, contextLength: 'big' }, { ...good, promptUsd: 'x' }, { ...good, completionUsd: undefined }, { ...good, tools: 1 }, { ...good, structuredOutputs: null }, { ...good, expiresAt: 5 }, null];
  const trimmed = { ...good };
  delete trimmed.expiresAt;
  const withGood = setup({ copy: { readAt: new Date(NOW - 1000).toISOString(), models: [good, trimmed, ...bad] } });
  try {
    const got = await withGood.service.list({});
    assert.deepEqual(
      got.models.map((model) => model.id),
      ['a/b', 'a/b'],
    );
    assert.equal(withGood.calls.length, 0);
  } finally {
    withGood.cleanup();
  }
  for (const copy of ['not json', '[]', { readAt: 5, models: [] }, { readAt: 'x', models: [] }, { readAt: 'yesterday', models: [] }, { readAt: new Date(NOW).toISOString(), models: 'x' }]) {
    const broken = setup({ copy, answers: [ok(FIXTURE)] });
    try {
      assert.equal((await broken.service.list({})).stale, false);
      assert.equal(broken.calls.length, 1);
    } finally {
      broken.cleanup();
    }
  }
});

test('two asks at once share one read; a copy that cannot be written is not an error', async () => {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const { service, calls, file, cleanup } = setup({
    answers: [
      async () => {
        await gate;
        return ok(FIXTURE);
      },
    ],
  });
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.mkdirSync(`${file}.tmp`);
    const one = service.list({});
    const two = service.list({ refresh: true });
    release();
    const [first, second] = await Promise.all([one, two]);
    assert.equal(calls.length, 1);
    assert.equal(first, second);
    assert.equal(first.stale, false);
    assert.ok(first.models.length > 0);
  } finally {
    cleanup();
  }
});
