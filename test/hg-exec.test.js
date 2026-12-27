// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const fx = require('../testing/hg-fixtures');

const { runHg, readHg, assertHgArg, revsetName, HG_MISSING } = require(srcPaths.file('hg-exec'));

test('runHg gives the output, trimmed unless raw, with hg in its plain mode', { skip: fx.skip }, async (t) => {
  const repo = fx.makeRepo(t);
  assert.equal(await runHg(['root'], repo), fs.realpathSync(repo));
  assert.equal(await readHg(['root'], repo, { raw: true }), `${fs.realpathSync(repo)}\n`);
});

test('a failure carries hg’s words without "abort: ", its code and its output', { skip: fx.skip }, async (t) => {
  const repo = fx.makeRepo(t);
  await assert.rejects(runHg(['init'], repo), (error) => {
    assert.match(error.message, /^repository .* already exists$/);
    assert.equal(error.code, 255);
    assert.match(error.stderr, /^abort: /);
    assert.equal(error.stdout, '');
    return true;
  });
  assert.equal(await runHg(['init'], repo, { allowExitCodes: [255] }), '');
});

test('input goes to standard input, and what hg writes to stderr is reported as it comes', { skip: fx.skipPosix }, async (t) => {
  fx.fakeHg(t, 'echo "$HGPLAIN $HGENCODING" >&2; cat');
  const said = [];
  const out = await runHg(['x'], undefined, { input: 'typed', onProgress: (text) => said.push(text) });
  assert.equal(out, 'typed');
  assert.equal(said.join(''), '1 utf-8\n');
});

test('what hg says on standard output is the message when stderr is empty', { skip: fx.skipPosix }, async (t) => {
  fx.fakeHg(t, 'echo "nothing changed"; exit 1');
  await assert.rejects(runHg(['commit'], undefined), { message: 'nothing changed', code: 1, stderr: '' });
});

test('a failure with nothing said names the command', { skip: fx.skipPosix }, async (t) => {
  fx.fakeHg(t, 'echo >&2; exit 3');
  await assert.rejects(runHg(['--quiet', 'pull'], undefined), { message: 'hg pull failed', code: 3 });
  await assert.rejects(runHg(['--quiet'], undefined), { message: 'hg  failed' });
});

test('a time limit and a signal stop the command', { skip: fx.skipPosix }, async (t) => {
  fx.fakeHg(t, 'exec sleep 20');
  await assert.rejects(runHg(['x'], undefined, { timeoutMs: 50 }), { code: null });
  const controller = new AbortController();
  const running = runHg(['x'], undefined, { signal: controller.signal });
  controller.abort();
  await assert.rejects(running, { code: 'ABORT_ERR' });
});

test('without hg the error says so, under its name on Windows too', async (t) => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform');
  t.after(() => Object.defineProperty(process, 'platform', platform));
  const looked = [];
  t.mock.method(fs, 'existsSync', (file) => {
    looked.push(file);
    return false;
  });
  for (const [system, name] of [
    ['linux', 'hg'],
    ['win32', 'hg.exe'],
  ]) {
    Object.defineProperty(process, 'platform', { ...platform, value: system });
    looked.length = 0;
    await assert.rejects(runHg(['root'], undefined), { message: HG_MISSING, code: 'hg-missing' });
    assert.ok(looked.every((file) => file.endsWith(name)));
  }
});

test('an argument of the page may not read as an option or hold a line break', () => {
  assert.equal(assertHgArg('name', 'branch'), 'name');
  for (const bad of [5, '', '-x', 'a\0b', 'a\nb']) assert.throws(() => assertHgArg(bad, 'branch'), /^Error: Invalid branch$/);
});

test('a name is a literal string in a revset', () => {
  assert.equal(revsetName('a"b\\c'), '"literal:a\\"b\\\\c"');
});
