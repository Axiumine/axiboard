// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The chosen model, as the voice asks it: made ready with one request that ends where the words of the user begin, let go
// of sooner where the memory is short or once it saw the screen, and asked once more when it wrote a call nobody can read.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const { MODEL, refused, said, startOllama, writeLines } = require('../testing/ollama-fake');
const { Ollama } = require(srcPaths.file('src/main/local-model/ollama'));
const { ModelProblem } = require(srcPaths.file('src/main/local-model/problem'));
const { LocalModel } = require(srcPaths.file('src/main/local-model/service'));

const never = () => new AbortController().signal;
const hasCode = (code) => (err) => {
  assert.equal(err.code, code, err.stack);
  return true;
};
const TOOL = { name: 'find', description: 'Finds.', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: {} };
const BEGINNING = { system: 'S', tools: [TOOL] };
const STEP = {
  messages: [
    { role: 'system', content: 'S' },
    { role: 'user', content: 'ciao' },
  ],
  tools: [TOOL],
};

async function setUp(t, { freeMb = 20_000, chosen = MODEL } = {}) {
  const ollama = await startOllama(t);
  const has = { freeMb, chosen, now: 1, errors: [] };
  const model = new LocalModel({
    ollama: new Ollama({ address: () => ollama.address }),
    chosen: () => has.chosen,
    freeMb: () => has.freeMb,
    now: () => has.now,
    log: { error: (...args) => has.errors.push(args) },
  });
  return { ollama, model, has, asked: () => ollama.asked('/api/chat') };
}

test('it is made ready with one request, long enough to have the engine keep what every command begins with, once', async (t) => {
  const { model, asked, has } = await setUp(t);
  await Promise.all([model.warm(BEGINNING), model.warm(BEGINNING)]);
  await model.warm(BEGINNING);
  const [
    {
      messages: [system, { role, content }],
      options: { num_batch: batch },
    },
  ] = asked();
  assert.deepEqual([asked().length, system, role, batch], [1, { role: 'system', content: 'S' }, 'user', 1024]);
  // Less than a batch, or the point that is kept is after where the words of the user begin; not much less, or it is far before.
  const words = content.split(' ').length;
  assert.ok(words > batch - 40 && words < batch - 15, String(words));
  assert.ok(asked().every(({ keep_alive: kept, tools, think, options }) => kept === '10m' && tools.length === 1 && !think && options.num_predict === 1));
  await model.warm({ ...BEGINNING, system: 'T' });
  assert.equal(asked().length, 2);
  // Ollama let go of it meanwhile.
  has.now += 10 * 60_000;
  await model.warm({ ...BEGINNING, system: 'T' });
  assert.equal(asked().length, 3);
});

test('a command that comes while it is made ready waits for it', async (t) => {
  const { model, asked } = await setUp(t);
  void model.warm(BEGINNING);
  const { text } = await model.step(STEP, never());
  assert.equal(text, 'Hello.');
  assert.deepEqual(
    asked().map(({ messages }) => messages[1].content.slice(0, 4)),
    ['x x ', 'ciao'],
  );
});

test('with no model chosen nothing is asked of Ollama', async (t) => {
  const { model, ollama } = await setUp(t, { chosen: '' });
  assert.equal(model.isChosen(), false);
  await model.warm(BEGINNING);
  await assert.rejects(model.step(STEP, never()), hasCode('missing'));
  assert.deepEqual(ollama.seen, []);
});

test('where the memory is short it is not loaded before it is needed, and is let go of soon', async (t) => {
  const { model, asked, has } = await setUp(t, { freeMb: 5000 });
  assert.equal(model.note(), '');
  await model.warm(BEGINNING);
  assert.deepEqual(asked(), []);
  assert.match(model.note(), /Little memory is free/);
  await model.step(STEP, never());
  assert.equal(asked()[0].keep_alive, '1m');
  has.freeMb = 20_000;
  await model.warm(BEGINNING);
  assert.equal(model.note(), '');
  assert.equal(asked().length, 2);
});

test('a beginning that was read again twice in a row says that the memory is short', async (t) => {
  const { model, ollama } = await setUp(t);
  ollama.chats = [said({ kept: 0 })];
  await model.step(STEP, never());
  await model.step(STEP, never());
  assert.equal(model.note(), '', 'it was never made ready: it had to read all of it');
  await model.warm(BEGINNING);
  ollama.chats = [said({ kept: 0 }), said(), said({ kept: 0 })];
  await model.step(STEP, never());
  await model.step(STEP, never());
  await model.step(STEP, never());
  assert.equal(model.note(), '');
  await model.step(STEP, never());
  assert.match(model.note(), /Little memory is free/);
});

test('a model that cannot be made ready is no error: the command says what is wrong', async (t) => {
  const { model, ollama, has, asked } = await setUp(t);
  ollama.models = [];
  await model.warm(BEGINNING);
  assert.deepEqual(has.errors, []);
  await assert.rejects(model.step(STEP, never()), hasCode('missing'));
  assert.deepEqual(asked(), []);
  const broken = new LocalModel({
    ollama: {
      running: async () => {
        throw new Error('a bug');
      },
    },
    chosen: () => MODEL,
    freeMb: () => 1,
    now: () => 1,
    log: { error: (...args) => has.errors.push(args) },
  });
  await broken.warm(BEGINNING);
  assert.equal(has.errors.length, 1);
});

test('a call that cannot be read is asked for once more, and not in the same words', async (t) => {
  const { model, ollama, asked } = await setUp(t);
  const bad = refused(500, 'XML syntax error on line 3');
  ollama.chats = [bad, said({ calls: [['find', {}]] })];
  assert.deepEqual((await model.step(STEP, never())).calls, [{ name: 'find', args: {} }]);
  assert.deepEqual(
    asked().map(({ options }) => options.temperature),
    [0, 0.5],
  );
  ollama.chats = [bad];
  await assert.rejects(model.step(STEP, never()), hasCode('bad-call'));
  ollama.chats = [refused(500, 'out of memory')];
  await assert.rejects(model.step(STEP, never()), hasCode('failed'));
  assert.equal(asked().length, 5);
});

test('a question with no tools has an answer, whole or not at all', async (t) => {
  const { model, ollama, asked } = await setUp(t);
  assert.equal(await model.answer({ system: 'S', user: 'U' }, never()), 'Hello.');
  assert.deepEqual(asked()[0].messages, [
    { role: 'system', content: 'S' },
    { role: 'user', content: 'U' },
  ]);
  assert.equal('tools' in asked()[0], false);
  await model.answer({ system: 'S', user: 'U', images: ['AAAA'], format: { type: 'object' }, maxTokens: 9 }, never());
  assert.deepEqual([asked()[1].messages[1].images, asked()[1].format, asked()[1].options.num_predict], [['AAAA'], { type: 'object' }, 9]);
  ollama.chats = [said({ texts: ['a'], more: { done_reason: 'length' } })];
  await assert.rejects(model.answer({ system: 'S', user: 'U' }, never()), hasCode('too-long'));
});

test('one that takes too long is stopped, and one the user cancels is not called slow', async (t) => {
  const { model, ollama } = await setUp(t);
  ollama.chats = [
    (response) => {
      writeLines(response, { message: { content: 'a' }, done: false });
    },
  ];
  const cancel = new AbortController();
  const cancelled = assert.rejects(model.step(STEP, cancel.signal), hasCode('cancelled'));
  cancel.abort();
  await cancelled;
  const real = AbortSignal.timeout;
  t.mock.method(AbortSignal, 'timeout', (ms) => real.call(AbortSignal, ms === 60_000 ? 30 : ms));
  await assert.rejects(model.step(STEP, never()), hasCode('too-slow'));
});

test('every problem has a sentence for the user', () => {
  for (const code of ['offline', 'elsewhere', 'cloud', 'missing', 'no-tools', 'bad-call', 'too-long', 'too-slow', 'cancelled', 'failed']) assert.match(new ModelProblem(code, 'x').forUser, /^[A-Z].*\.$/);
});

test('another model is chosen: the memory of the one before is given back, once, and the new one is made ready', async (t) => {
  const { model, ollama, has, asked } = await setUp(t);
  ollama.models.push({ name: 'other' });
  await model.warm(BEGINNING);
  ollama.loaded.push(MODEL);
  has.chosen = 'other';
  await model.step(STEP, never());
  assert.deepEqual([ollama.asked('/api/generate').map(({ model: name, keep_alive: kept }) => [name, kept]), ollama.loaded], [[[MODEL, 0]], ['other']]);
  await model.warm(BEGINNING);
  assert.deepEqual(
    asked().map(({ model: name }) => name),
    [MODEL, 'other', 'other'],
  );
  assert.equal(ollama.asked('/api/generate').length, 1);
});

test('what it saw of the screen leaves the memory with the model, once; one that read only words stays', async (t) => {
  const { model, ollama, has, asked } = await setUp(t);
  const unloaded = () => ollama.asked('/api/generate').map(({ model: name, keep_alive: kept }) => [name, kept]);
  const look = () => model.answer({ system: 'S', user: 'U', images: ['AAAA'] }, never());
  await model.warm(BEGINNING);
  await model.answer({ system: 'S', user: 'U' }, never());
  assert.equal(model.forgetPictures(), null);
  assert.deepEqual(unloaded(), []);
  await look();
  ollama.loaded = [MODEL];
  void model.forgetPictures();
  await model.forgetPictures();
  assert.deepEqual([unloaded(), ollama.loaded], [[[MODEL, 0]], []]);
  const before = asked().length;
  await model.warm(BEGINNING);
  assert.equal(asked().length, before + 1, 'it has to be made ready anew');
  // Another one looks: the one before is let go of as ever, and the pictures are of the new one.
  ollama.models.push({ name: 'other' });
  has.chosen = 'other';
  await look();
  ollama.loaded = ['other'];
  await model.forgetPictures();
  assert.deepEqual(unloaded().at(-1), ['other', 0]);
});

test('one that cannot be let go of is written in the log, and stops nobody', async (t) => {
  const { has } = await setUp(t);
  const broken = new LocalModel({
    ollama: {
      chat: async () => ({ text: 'a', isCut: false }),
      unload: async () => {
        throw new Error('a bug');
      },
    },
    chosen: () => MODEL,
    freeMb: () => 1,
    now: () => 1,
    log: { error: (...args) => has.errors.push(args) },
  });
  await broken.answer({ system: 'S', user: 'U', images: ['AAAA'] }, never());
  await broken.forgetPictures();
  assert.equal(has.errors.length, 1);
});
