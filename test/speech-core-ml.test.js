// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The program that runs a Core ML model, seen from the engine's process: what goes in, what comes back, and what is
// said when it falls. The program is a made-up one (speech-core-ml-real.test.js has the real one).
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { CoreMlModel, coreMlProgram, preparedModelsOf, startProgram } = require(srcPaths.file('src/main/speech/core-ml'));

/** What the program is, from outside. */
class FakeProgram extends EventEmitter {
  written = [];
  stdin = Object.assign(new EventEmitter(), {
    write: (bytes) => {
      this.written.push(bytes);
    },
  });
  stdout = Object.assign(new EventEmitter(), { setEncoding: () => this.stdout });

  say(...lines) {
    this.stdout.emit('data', lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
  }
}

function setUp() {
  const programs = [];
  const model = new CoreMlModel(() => {
    const program = new FakeProgram();
    programs.push(program);
    return program;
  });
  return { model, programs };
}
const settled = () =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

test('it is started once, and loaded when it says so', async () => {
  const { model, programs } = setUp();
  assert.equal(programs.length, 0);
  let isLoaded = false;
  const loading = model.load().then(() => {
    isLoaded = true;
  });
  await settled();
  assert.deepEqual([programs.length, isLoaded], [1, false]);
  programs[0].say({ ready: 'yes' });
  await loading;
  await model.load();
  assert.equal(programs.length, 1);
});

test('a piece goes in as its length and its samples, and its text comes back in order, however the lines come', async () => {
  const { model, programs } = setUp();
  const loading = model.load();
  const [program] = programs;
  program.say({ ready: 'yes' });
  await loading;
  const whole = Float32Array.of(9, 0.5, -1, 9);
  const texts = [model.transcribe(whole.subarray(1, 3)), model.transcribe(Float32Array.of(0.25))];
  await settled();
  assert.deepEqual([program.written[0].readUInt32LE(0), program.written[0].length, program.written[0].readFloatLE(4), program.written[0].readFloatLE(8)], [2, 12, 0.5, -1]);
  assert.equal(program.written[1].readUInt32LE(0), 1);
  for (const part of ['{"text":"Apri il', ' piano"}\n{"te', 'xt":"Sì"}\n']) program.stdout.emit('data', part);
  assert.deepEqual(await Promise.all(texts), ['Apri il piano', 'Sì']);
});

test('a model that does not load says why', async () => {
  const { model, programs } = setUp();
  const loading = model.load();
  programs[0].say({ error: 'The model has other parts' });
  await assert.rejects(loading, /The model has other parts/);
});

test('a piece that fails is told, and the next one is written', async () => {
  const { model, programs } = setUp();
  const loading = model.load();
  programs[0].say({ ready: 'yes' });
  await loading;
  const texts = [1, 2, 3].map((value) => model.transcribe(Float32Array.of(value)));
  await settled();
  programs[0].say({ error: 'no memory' });
  programs[0].stdout.emit('data', 'not JSON\n');
  programs[0].say({ text: 'Eccomi' }, { text: 'nobody asked' });
  programs[0].stdout.emit('data', 'nor this\n');
  programs[0].say({ error: 'nor this' });
  await assert.rejects(texts[0], /no memory/);
  await assert.rejects(texts[1], /cannot be read/);
  assert.equal(await texts[2], 'Eccomi');
});

test('when it falls, whoever waits is told, and the next piece starts it again', async () => {
  for (const fall of [(program) => program.emit('exit', 139), (program) => program.emit('error', new Error('ENOENT')), (program) => program.stdin.emit('error', new Error('EPIPE'))]) {
    const { model, programs } = setUp();
    const loading = model.load();
    programs[0].say({ ready: 'yes' });
    await loading;
    const text = model.transcribe(Float32Array.of(1));
    await settled();
    fall(programs[0]);
    await assert.rejects(text, /stopped/);
    const again = model.transcribe(Float32Array.of(2));
    programs[0].emit('exit', 0);
    assert.equal(programs.length, 2);
    programs[1].say({ ready: 'yes' });
    await settled();
    programs[1].say({});
    assert.equal(await again, '');
  }
});

test('the program is in the packed app of a Mac that can run the models, and nowhere else', () => {
  const mac = { platform: 'darwin', release: '23.0.0', resourcesPath: '/app', exists: () => true };
  assert.equal(coreMlProgram(mac), path.join('/app', 'bin', 'axiboard-speech'));
  for (const change of [{ platform: 'win32' }, { release: '22.6.0' }, { resourcesPath: undefined }, { exists: () => false }]) assert.equal(coreMlProgram({ ...mac, ...change }), null, JSON.stringify(change));
});

test('what macOS makes ready is in the caches, under the name of the program', () => {
  assert.equal(preparedModelsOf('/home/ann'), path.join('/home/ann', 'Library/Caches', 'axiboard-speech'));
});

test('it is given the folder of the model, and none of the keys of the environment', async (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'speech-core-ml-'));
  t.after(() => {
    fs.rmSync(folder, { recursive: true, force: true });
  });
  // Node in the place of the program, and a script in the place of the model.
  const script = path.join(folder, 'model.js');
  fs.writeFileSync(script, 'process.stdout.write(JSON.stringify(process.env));');
  const child = startProgram(process.execPath, script, { HOME: '/home/ann', SECRET_KEY: 'hidden', PATH: '/bin' });
  let said = '';
  child.stdout.setEncoding('utf8').on('data', (piece) => {
    said += piece;
  });
  await new Promise((resolve) => {
    child.stdout.on('end', resolve);
  });
  const { HOME, SECRET_KEY, PATH } = JSON.parse(said);
  assert.deepEqual([HOME, SECRET_KEY, PATH], ['/home/ann', undefined, undefined]);
  const usual = startProgram(process.execPath, '--version');
  // The line can come in pieces, and a program that ended can still have some of it on the way.
  let version = '';
  usual.stdout.setEncoding('utf8').on('data', (piece) => {
    version += piece;
  });
  await new Promise((resolve) => {
    usual.on('close', resolve);
  });
  assert.match(version, /^v\d+/);
});
