// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The local model: Ollama is only ever on this computer, a model of its cloud is refused before anything is sent to it,
// and an answer that goes wrong or on for too long ends in a problem with a code. Ollama is a made-up server.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { MODEL, refused, said, startOllama, writeLines } = require('../testing/ollama-fake');
const { endpointOf } = require(srcPaths.file('src/main/local-model/address'));
const { DEFAULT_MODEL, isOffered, OFFERED } = require(srcPaths.file('src/main/local-model/catalog'));
const { bodyOf } = require(srcPaths.file('src/main/local-model/chat'));
const { isCloudName, isModelName, isRemote, isSameModel, staysInMemory } = require(srcPaths.file('src/main/local-model/names'));
const { Ollama } = require(srcPaths.file('src/main/local-model/ollama'));
const { VOICE_FIELDS } = require(srcPaths.file('shared/src/settings-voice'));

const HERE = [{ address: '127.0.0.1', family: 4 }];
const never = () => new AbortController().signal;
const hasCode = (code) => (err) => {
  assert.equal(err.name, 'ModelProblem', err.stack);
  assert.equal(err.code, code);
  return true;
};
const at = (ollama) => new Ollama({ address: () => ollama.address });
const TOOL = { name: 'find', description: 'Finds.', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: {} };
const ask = (more = {}) => ({ model: MODEL, messages: [{ role: 'user', content: 'ciao' }], keepAlive: '10m', maxTokens: 100, ...more });

// --- The address ---

const asked = async (given, found = HERE) => {
  const names = [];
  const endpoint = await endpointOf(given, async (name) => {
    names.push(name);
    return found;
  });
  return { ...endpoint, names };
};

test('the address is read as OLLAMA_HOST is written, and is of this computer by itself', async () => {
  for (const none of [undefined, '']) assert.deepEqual(await asked(none), { host: '127.0.0.1', port: 11434, names: ['127.0.0.1'] });
  assert.deepEqual(await asked(' localhost '), { host: '127.0.0.1', port: 11434, names: ['localhost'] });
  assert.deepEqual(await asked(':5000'), { host: '127.0.0.1', port: 5000, names: ['127.0.0.1'] });
  assert.deepEqual(await asked('0.0.0.0:5000'), { host: '127.0.0.1', port: 5000, names: ['127.0.0.1'] });
  assert.deepEqual(await asked('http://my-mac'), { host: '127.0.0.1', port: 80, names: ['my-mac'] });
  assert.deepEqual(await asked('[::1]:99', [{ address: '::1', family: 6 }]), { host: '::1', port: 99, names: ['::1'] });
});

test('an address that is not of this computer is refused, whatever its name says', async () => {
  const outside = { address: '192.168.1.9', family: 4 };
  await assert.rejects(asked('localhost', [outside]), hasCode('elsewhere'));
  await assert.rejects(asked('localhost', [...HERE, outside]), hasCode('elsewhere'));
  await assert.rejects(asked('localhost', [{ address: '2001:db8::1', family: 6 }]), hasCode('elsewhere'));
  await assert.rejects(asked('localhost', []), hasCode('elsewhere'));
  await assert.rejects(asked('https://127.0.0.1'), hasCode('elsewhere'));
  await assert.rejects(asked('http://user@127.0.0.1'), hasCode('elsewhere'));
  await assert.rejects(asked('http://:secret@127.0.0.1'), hasCode('elsewhere'));
  await assert.rejects(asked('not an address'), hasCode('elsewhere'));
  await assert.rejects(
    endpointOf('nowhere', async () => {
      throw new Error('ENOTFOUND');
    }),
    hasCode('offline'),
  );
});

test('the connection goes to the number that was checked, and a name is resolved by the system', async (t) => {
  const ollama = await startOllama(t);
  const port = ollama.address.split(':')[1];
  assert.equal((await new Ollama({ address: () => `localhost:${port}` }).running())?.version, '0.40.25');
  await assert.rejects(new Ollama({ address: () => `localhost:${port}`, lookup: async () => [{ address: '10.0.0.1', family: 4 }] }).running(), hasCode('elsewhere'));
  // The first is this computer, so a question sent before the check would reach this Ollama.
  const before = ollama.seen.length;
  const mixed = new Ollama({ address: () => `localhost:${port}`, lookup: async () => [...HERE, { address: '10.0.0.1', family: 4 }] });
  await assert.rejects(mixed.running(), hasCode('elsewhere'));
  assert.equal(ollama.seen.length, before, 'not even the list of its models is asked');
});

// --- The names ---

test('a model of the cloud is known by the end of its name, or by what Ollama says of it', () => {
  for (const name of ['gpt-oss:120b-cloud', 'glm-4.6:cloud', 'x:CLOUD', ' deepseek-v3.1:671b-cloud ', 'cloud']) assert.equal(isCloudName(name), true, name);
  for (const name of [MODEL, 'cloudy:4b', 'my-cloud-notes:4b', 'soundcloud']) assert.equal(isCloudName(name), false, name);
  assert.equal(isRemote({ remote_host: 'https://ollama.com:443' }), true);
  assert.equal(isRemote({ remote_model: 'gpt-oss:120b' }), true);
  assert.equal(isRemote({ remote_host: '' }), false);
  assert.equal(isRemote(null), false);
});

test('a name is a name, and "latest" may be left out', () => {
  assert.equal(isModelName('registry.example/owner/name:4b'), true);
  assert.equal(isModelName('two words'), false);
  assert.equal(isModelName('a'.repeat(201)), false);
  assert.equal(isSameModel('mine', 'mine:latest'), true);
  assert.equal(isSameModel('localhost:99/mine', 'localhost:99/mine:latest'), true);
  assert.equal(isSameModel('mine:4b', 'mine'), false);
  assert.equal(isOffered(DEFAULT_MODEL), true);
  assert.equal(isOffered('mine'), false);
  assert.ok(OFFERED.every(({ name }) => isModelName(name) && !isCloudName(name)));
});

test('the model of the settings, before the user chooses one, is the default of the ones that are offered', () => {
  assert.equal(VOICE_FIELDS.find(({ key }) => key === 'voiceModel')?.default, DEFAULT_MODEL);
});

// --- What there is ---

test('it lists what is on this computer, without the models that stand for one on a server', async (t) => {
  const ollama = await startOllama(t, [{ name: MODEL, size: 7 }, { name: 'glm:cloud' }, { name: 'mine', remote_host: 'https://ollama.com' }]);
  assert.deepEqual(await at(ollama).running(), { version: '0.40.25', models: [{ name: MODEL, bytes: 7 }] });
  ollama.instead['/api/tags'] = (response) => response.end('{}');
  assert.deepEqual((await at(ollama).running())?.models, []);
  ollama.instead['/api/tags'] = (response) => response.end('{"models":[{"details":{"format":"gguf"}}]}');
  assert.deepEqual((await at(ollama).running())?.models, [{ name: '', bytes: 0 }]);
});

test('Ollama that is not running is no error, one that answers nonsense is', async (t) => {
  assert.equal(await new Ollama({ address: () => '127.0.0.1:1' }).running(), null);
  const ollama = await startOllama(t);
  ollama.instead['/api/version'] = (response) => response.end('<html>');
  await assert.rejects(at(ollama).running(), hasCode('failed'));
  ollama.instead['/api/version'] = (response) => response.end();
  await assert.rejects(at(ollama).running(), hasCode('failed'));
  ollama.instead['/api/version'] = (response) => response.writeHead(302, { location: 'http://example.com/' }).end();
  await assert.rejects(at(ollama).running(), hasCode('failed'));
});

test('what a model can do is asked once, and again when it is another under the same name', async (t) => {
  const ollama = await startOllama(t, [{ name: MODEL, digest: 'one' }]);
  const app = at(ollama);
  assert.deepEqual(await app.abilitiesOf(MODEL), { callsTools: true, sees: true, reasons: true });
  await app.abilitiesOf(MODEL);
  assert.equal(ollama.asked('/api/show').length, 1);
  ollama.models = [{ name: MODEL, digest: 'two', capabilities: ['completion'] }];
  assert.deepEqual(await app.abilitiesOf(MODEL), { callsTools: false, sees: false, reasons: false });
  await assert.rejects(app.chat(ask({ tools: [TOOL] }), { signal: never() }), hasCode('no-tools'));
});

// --- Never a server ---

test('a model of the cloud is refused before anything is asked about it', async (t) => {
  const ollama = await startOllama(t, [{ name: 'glm:cloud' }, { name: 'mine:latest', remote_host: 'https://ollama.com' }, { name: 'hidden:latest', shown: { remote_model: 'gpt-oss:120b' } }]);
  const app = at(ollama);
  await assert.rejects(app.chat(ask({ model: 'glm:cloud' }), { signal: never() }), hasCode('cloud'));
  await assert.rejects(app.chat(ask({ model: 'not a name' }), { signal: never() }), hasCode('cloud'));
  await app.unload('glm:cloud');
  await assert.rejects(app.download('glm:cloud', { signal: never(), onProgress: () => {} }), hasCode('cloud'));
  await assert.rejects(app.download('not a name', { signal: never(), onProgress: () => {} }), hasCode('cloud'));
  assert.deepEqual(ollama.seen, []);
  await assert.rejects(app.chat(ask({ model: 'mine' }), { signal: never() }), hasCode('cloud'));
  assert.deepEqual(
    ollama.seen.map(({ path }) => path),
    ['/api/tags'],
  );
  await assert.rejects(app.chat(ask({ model: 'hidden' }), { signal: never() }), hasCode('cloud'));
  assert.deepEqual(ollama.asked('/api/chat'), []);
});

// --- Never the disk ---

test('only a model in GGUF keeps what it is asked in the memory alone', () => {
  assert.equal(staysInMemory({ details: { format: 'gguf' } }), true);
  for (const said of [{ details: { format: 'safetensors', runner: 'mlx' } }, { details: { format: 'one of tomorrow' } }, { details: { format: '' } }, { details: {} }, {}, null]) assert.equal(staysInMemory(said), false, JSON.stringify(said));
});

test('a model that would leave on the disk what it is asked is refused before anything is sent to it, and is not listed', async (t) => {
  const kept = [
    { name: 'apple:4b', format: 'safetensors' },
    { name: 'new:4b', format: 'one of tomorrow' },
    { name: 'silent:4b', format: null },
  ];
  const ollama = await startOllama(t, [{ name: MODEL, size: 7 }, ...kept]);
  const app = at(ollama);
  for (const { name } of kept) {
    await assert.rejects(app.chat(ask({ model: name }), { signal: never() }), (err) => hasCode('on-disk')(err) && /could keep what you say on the disk/.test(err.forUser));
    await assert.rejects(app.abilitiesOf(name), hasCode('on-disk'));
  }
  assert.deepEqual([...new Set(ollama.seen.map(({ path }) => path))], ['/api/tags']);
  assert.deepEqual((await app.running())?.models, [{ name: MODEL, bytes: 7 }]);
});

test('a model whose files are changed under the same name is looked at again, each time', async (t) => {
  const ollama = await startOllama(t, [{ name: MODEL, digest: 'one' }]);
  const app = at(ollama);
  await app.chat(ask(), { signal: never() });
  ollama.models = [{ name: MODEL, digest: 'one', format: 'safetensors' }];
  await assert.rejects(app.chat(ask(), { signal: never() }), hasCode('on-disk'));
  assert.equal(ollama.asked('/api/chat').length, 1);
});

test('an answer that comes from a server is cut at its first piece', async (t) => {
  const ollama = await startOllama(t);
  ollama.chats = [
    (response) => {
      writeLines(response, { remote_host: 'https://ollama.com', message: { content: 'x' }, done: false });
    },
  ];
  const heard = [];
  await assert.rejects(at(ollama).chat(ask(), { signal: never(), onText: (text) => heard.push(text) }), hasCode('cloud'));
  assert.deepEqual(heard, []);
  ollama.chats = [refused(403, 'cloud is disabled')];
  await assert.rejects(at(ollama).chat(ask(), { signal: never() }), hasCode('cloud'));
});

// --- An answer ---

test('an answer is put together from its pieces, with the calls and whether all was read again', async (t) => {
  const ollama = await startOllama(t);
  ollama.chats = [said({ texts: ['Ec', 'co.'], calls: [['find', { query: 'x' }]], kept: 2199 })];
  const heard = [];
  const answer = await at(ollama).chat(ask({ tools: [TOOL] }), { signal: never(), onText: (text) => heard.push(text) });
  assert.deepEqual(answer, { text: 'Ecco.', calls: [{ name: 'find', args: { query: 'x' } }], isReadAgain: true, isCut: false });
  assert.deepEqual(heard, ['Ec', 'Ecco.']);
  ollama.chats = [said({ texts: ['a'], more: { done_reason: 'length' } })];
  assert.deepEqual(await at(ollama).chat(ask(), { signal: never() }), { text: 'a', calls: [], isReadAgain: false, isCut: true });
});

test('a version of Ollama that does not say what it had kept is judged by the time it took', async (t) => {
  const ollama = await startOllama(t);
  for (const [ns, isReadAgain] of [
    [2.7e9, true],
    [9e7, false],
    [undefined, false],
  ]) {
    ollama.chats = [said({ more: { prompt_eval_cached_count: undefined, prompt_eval_duration: ns } })];
    assert.equal((await at(ollama).chat(ask(), { signal: never() })).isReadAgain, isReadAgain, String(ns));
  }
});

test('a call that is written badly has no name and no arguments, and is for who runs it to refuse', async (t) => {
  const ollama = await startOllama(t);
  ollama.chats = [
    (response) => {
      writeLines(response, { message: { tool_calls: [null, { function: { name: 3, arguments: 'x' } }] }, done: true });
      response.end();
    },
  ];
  assert.deepEqual((await at(ollama).chat(ask(), { signal: never() })).calls, [
    { name: '', args: {} },
    { name: '', args: {} },
  ]);
});

test('what is asked says every time what Ollama would otherwise choose', () => {
  const messages = [
    { role: 'system', content: 'S' },
    { role: 'user', content: 'U', images: ['AAAA'] },
    { role: 'assistant', content: '', calls: [{ name: 'find', args: { query: 'x' } }] },
    { role: 'tool', name: 'find', content: '{}' },
    { role: 'assistant', content: 'Fine.' },
  ];
  assert.deepEqual(bodyOf(ask({ messages, tools: [TOOL], format: { type: 'object' } })), {
    model: MODEL,
    stream: true,
    think: false,
    keep_alive: '10m',
    messages: [messages[0], messages[1], { role: 'assistant', content: '', tool_calls: [{ function: { name: 'find', arguments: { query: 'x' } } }] }, { role: 'tool', tool_name: 'find', content: '{}' }, { role: 'assistant', content: 'Fine.' }],
    tools: [{ type: 'function', function: { name: 'find', description: 'Finds.', parameters: TOOL.inputSchema } }],
    format: { type: 'object' },
    options: { temperature: 0, seed: 1, num_ctx: 8192, num_batch: 1024, num_predict: 100 },
  });
  assert.equal(bodyOf(ask({ think: true })).think, true);
});

test('what goes wrong has a code: a call nobody can read, a model that is gone, an answer with no end', async (t) => {
  const ollama = await startOllama(t);
  const app = at(ollama);
  const code = async (chat, expected) => {
    ollama.chats = [chat];
    await assert.rejects(app.chat(ask(), { signal: never() }), hasCode(expected));
  };
  await code(refused(500, 'XML syntax error on line 3: element <function> closed by </parameter>'), 'bad-call');
  await code(refused(500, 'out of memory'), 'failed');
  await code(refused(404, 'model not found'), 'missing');
  await code((response) => response.writeHead(500).end(), 'failed');
  await code((response) => {
    writeLines(response, { error: 'XML syntax error on line 1' });
    response.end();
  }, 'bad-call');
  await code((response) => {
    writeLines(response, { message: { content: 'a' }, done: false });
    response.end();
  }, 'failed');
  await code((response) => {
    writeLines(response, { message: { content: 'a' }, done: false });
    response.destroy();
  }, 'offline');
  await code((response) => {
    response.end('x'.repeat(4_000_001));
  }, 'too-long');
  await code(said({ texts: ['x'.repeat(100_001)] }), 'too-long');
  await code(said({ calls: Array.from({ length: 9 }, () => ['find', {}]) }), 'too-long');
  await assert.rejects(app.chat(ask({ model: 'other' }), { signal: never() }), hasCode('missing'));
});

test('what is cancelled closes the connection, and Ollama stops writing', async (t) => {
  const ollama = await startOllama(t);
  const cancel = new AbortController();
  const closed = new Promise((resolve) => {
    ollama.chats = [
      (response) => {
        response.on('close', resolve);
        writeLines(response, { message: { content: 'a' }, done: false });
      },
    ];
  });
  await assert.rejects(
    at(ollama).chat(ask(), {
      signal: cancel.signal,
      onText: () => {
        cancel.abort();
      },
    }),
    hasCode('cancelled'),
  );
  await closed;
});

// --- The memory, and a download ---

test('a model is taken out of the memory only when it is in it', async (t) => {
  const ollama = await startOllama(t);
  const app = at(ollama);
  await app.unload(MODEL);
  assert.deepEqual(ollama.asked('/api/generate'), []);
  ollama.loaded = [MODEL];
  await app.unload(MODEL);
  assert.deepEqual(ollama.asked('/api/generate'), [{ model: MODEL, keep_alive: 0, stream: false }]);
  ollama.instead['/api/ps'] = (response) => response.end('{}');
  await app.unload(MODEL);
  await new Ollama({ address: () => '127.0.0.1:1' }).unload(MODEL);
  await assert.rejects(
    new Ollama({
      address: () => {
        throw new Error('a bug');
      },
    }).unload(MODEL),
    /a bug/,
  );
});

test('a download says how much of all its files has come, and is over when Ollama says so', async (t) => {
  const ollama = await startOllama(t, []);
  const app = at(ollama);
  const steps = [];
  await app.download(MODEL, { signal: never(), onProgress: (step) => steps.push(step) });
  assert.deepEqual(steps, [
    { done: 0, total: 0 },
    { done: 100, total: 300 },
    { done: 100, total: 400 },
    { done: 300, total: 400 },
  ]);
  assert.deepEqual(ollama.asked('/api/pull'), [{ model: MODEL, stream: true }]);
  ollama.instead['/api/pull'] = (response) => {
    writeLines(response, { status: 'x', digest: 'd' });
    response.end();
  };
  await assert.rejects(app.download(MODEL, { signal: never(), onProgress: () => {} }), hasCode('failed'));
  ollama.instead['/api/pull'] = refused(500, 'pull model manifest: file does not exist');
  await assert.rejects(app.download(MODEL, { signal: never(), onProgress: () => {} }), hasCode('failed'));
});

test('the files of a model are those its Modelfile names on this computer, asked once with what it can do', async (t) => {
  const [first, second] = ['sha256-a', 'sha256-b'].map((name) => path.resolve('/models/blobs', name));
  const modelfile = `# FROM ${MODEL}\n\nFROM ${first}\nFROM ${second} \nFROM another:latest\nTEMPLATE """FROM me"""\n`;
  const ollama = await startOllama(t, [{ name: MODEL, shown: { modelfile } }]);
  const app = at(ollama);
  assert.deepEqual(await app.filesOf(MODEL), [first, second]);
  await app.abilitiesOf(MODEL);
  assert.equal(ollama.asked('/api/show').length, 1);
});
