// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Voice › Commands in the main process (src/main/local-model/setup.ts): what there is, a download with how
// far it is, and a try that does nothing. Ollama is the made up one of the tests.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const srcPaths = require('../testing/paths');
const { MODEL, refused, startOllama, writeLines } = require('../testing/ollama-fake');

const { ModelSetup } = require(srcPaths.file('src/main/local-model/setup'));
const { Ollama } = require(srcPaths.file('src/main/local-model/ollama'));
const { ModelProblem } = require(srcPaths.file('src/main/local-model/problem'));

async function settingUp(t, { models, chosen = MODEL, understand = async () => ({ calls: [{ name: 'run_app_command', args: {} }] }) } = {}) {
  const ollama = await startOllama(t, models);
  const [told, errors, clock] = [[], [], { now: 1000 }];
  const setup = new ModelSetup({
    ollama: new Ollama({ address: () => ollama.address }),
    chosen: () => chosen,
    understand,
    now: () => clock.now,
    changed: (state) => {
      told.push(structuredClone(state));
    },
    log: {
      error: (...args) => {
        errors.push(args.join(' '));
      },
    },
  });
  return { ollama, setup, told, errors, clock };
}

test('it lists what is offered, then what else is on the computer, and never a model of the cloud', async (t) => {
  const { setup } = await settingUp(t, { models: [{ name: 'own:7b', size: 7e9 }, { name: MODEL, size: 4.1e9 }, { name: 'big:cloud' }, { name: 'far:1b', remote_host: 'https://ollama.com' }] });
  const { isRunning, chosen, models, problem, download } = await setup.state();
  assert.deepEqual([isRunning, chosen, problem, download], [true, MODEL, null, null]);
  assert.deepEqual(
    models.map(({ name, bytes, isInstalled, about }) => [name, bytes, isInstalled, about !== '']),
    [
      [MODEL, 4.1e9, true, true],
      ['qwen3.5:9b-q4_K_M', 6.6e9, false, true],
      ['own:7b', 7e9, true, false],
    ],
  );
});

test('it says why the chosen model cannot be used, and what else goes wrong only in the log', async (t) => {
  const problemOf = async (options, change = () => {}) => {
    const { ollama, setup, errors } = await settingUp(t, options);
    change(ollama);
    return [(await setup.state()).problem, errors.length];
  };
  assert.match((await problemOf({ chosen: 'gone:1b' }))[0], /not on this computer/);
  assert.match((await problemOf({ models: [{ name: MODEL, capabilities: ['completion'] }] }))[0], /cannot use tools/);
  assert.match((await problemOf({ chosen: 'big:cloud' }))[0], /runs on a server/);
  assert.deepEqual(await problemOf({ chosen: '' }), [null, 0]);
  const broken = new ModelSetup({
    ollama: {
      running: async () => {
        throw new TypeError('secret words');
      },
    },
    chosen: () => MODEL,
    log: { error: () => {} },
  });
  assert.equal((await broken.state()).problem, 'Ollama could not be asked.');
});

test('without Ollama it says so, and nothing is wrong with the model', async (t) => {
  const { setup, ollama } = await settingUp(t);
  await new Promise((resolve) => {
    ollama.server.close(resolve);
    ollama.server.closeAllConnections();
  });
  const { isRunning, problem, models } = await setup.state();
  assert.deepEqual([isRunning, problem, models.every(({ isInstalled }) => !isInstalled)], [false, null, true]);
});

test('a download tells how far it is a few times a second, and the model is there at its end', async (t) => {
  const { setup, ollama, told, clock } = await settingUp(t, { models: [] });
  ollama.instead['/api/pull'] = (response, body) => {
    writeLines(response, ...[100, 200, 300].map((completed) => ({ status: 'pulling', digest: 'sha256:a', total: 300, completed })), { status: 'success' });
    ollama.models.push({ name: body.model });
    response.end();
  };
  const real = setup.download(MODEL);
  await setup.download('qwen3.5:9b-q4_K_M');
  await real;
  assert.deepEqual(
    told.map(({ download }) => download && download.done),
    [0, null],
    'the clock did not move',
  );
  assert.deepEqual([told.at(-1).models[0].isInstalled, told.at(-1).problem, ollama.asked('/api/pull').length], [true, null, 1], 'one at a time');
  told.length = 0;
  setup.download('own:7b');
  assert.deepEqual([told, ollama.asked('/api/pull').length], [[], 1], 'only what is offered');
  let time = clock.now;
  Object.defineProperty(clock, 'now', { get: () => (time += 300) });
  await setup.download(MODEL);
  assert.deepEqual(
    told.map(({ download }) => download && [download.done, download.total]),
    [[0, 0], [100, 300], [200, 300], [300, 300], null],
  );
});

test('a download that is cancelled ends with nothing to say; one that fails says why, until the next', async (t) => {
  const { setup, ollama, told } = await settingUp(t, { models: [] });
  setup.cancel();
  ollama.instead['/api/pull'] = (response) => {
    writeLines(response, { status: 'pulling', digest: 'sha256:a', total: 300, completed: 1 });
    setup.cancel();
  };
  await setup.download(MODEL);
  assert.deepEqual([told.at(-1).download, told.at(-1).problem === null || /not on this computer/.test(told.at(-1).problem)], [null, true]);
  ollama.instead['/api/pull'] = refused(500, 'disk');
  await setup.download(MODEL);
  assert.equal(told.at(-1).problem, 'The model could not answer.');
  delete ollama.instead['/api/pull'];
  await setup.download(MODEL);
  assert.equal(told.at(-1).problem, null);
});

test('the try gives a command to the model as the voice does, and does nothing of what it answers', async (t) => {
  const said = [];
  const good = await settingUp(t, {
    understand: async (words) => {
      said.push(words);
      good.clock.now += 840;
      return { calls: [{ name: 'run_app_command', args: {} }] };
    },
  });
  assert.deepEqual([await good.setup.tryIt(), said], [{ ok: true, said: 'Open the settings', ms: 840 }, ['Open the settings']]);
  for (const calls of [[], [{ name: 'stop_session', args: {} }]]) {
    const { setup } = await settingUp(t, { understand: async () => ({ calls }) });
    assert.match((await setup.tryIt()).error, /did not understand/);
  }
  const slow = await settingUp(t, {
    understand: async () => {
      throw new ModelProblem('too-slow', 'slow');
    },
  });
  assert.deepEqual(await slow.setup.tryIt(), { ok: false, said: 'Open the settings', error: 'The model took too long, and was stopped.' });
});

test('each model on the computer says where it is, but the files that Axiboard may not see', async (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'local-model-setup-'));
  t.after(() => {
    fs.rmSync(folder, { recursive: true, force: true });
  });
  const at = path.join(folder, 'sha256-a');
  fs.writeFileSync(at, 'seven b');
  const { setup } = await settingUp(t, { models: [{ name: MODEL, shown: { modelfile: `FROM ${at}\nFROM ${path.join(folder, 'gone')}\n` } }, { name: 'own:7b' }, { name: 'hidden:1b', shown: { remote_model: 'gpt-oss:120b' } }] });
  const { models } = await setup.state();
  assert.deepEqual(
    models.map(({ name, files }) => [name, files]),
    [
      [MODEL, [{ path: at, bytes: 7 }]],
      ['qwen3.5:9b-q4_K_M', []],
      ['own:7b', []],
      ['hidden:1b', []],
    ],
  );
});
