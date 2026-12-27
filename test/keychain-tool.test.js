// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// keychain-tool.ts: the key of the secret box in an entry of the login keychain, made and read with /usr/bin/security,
// and the program runner under it.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fakeSecurity } = require('../testing/fake-security');

const { createToolKey, keychainEntry, runProgram, runSecurity } = require(srcPaths.file('keychain-tool'));

const ENTRY = { service: 'Probe secret key', account: 'default' };
const counter = () => {
  let n = 0;
  return (size) => Buffer.alloc(size, ++n);
};
const make = (security, random = counter()) => createToolKey({ run: security.run, random, entry: ENTRY });

test('the entry of the installed app is `default`, and any other data folder has an account of its own, named after its path', () => {
  assert.deepEqual(keychainEntry('Probe', undefined), { service: 'Probe', account: 'default' });
  assert.deepEqual(keychainEntry('Probe', ''), { service: 'Probe', account: 'default' });
  const dev = keychainEntry('Probe', '/tmp/probe-dev');
  assert.match(dev.account, /^data-[0-9a-f]{16}$/);
  assert.equal(dev.account, keychainEntry('Probe', '/tmp/probe-dev/').account);
  assert.equal(dev.account, keychainEntry('Probe', '/tmp/probe-dev/../probe-dev').account);
  assert.notEqual(dev.account, keychainEntry('Probe', '/tmp/probe-other').account);
  assert.ok(!dev.account.includes('probe-dev'));
});

test('a data folder named by the variable that is the default folder has the account of the default one', () => {
  assert.deepEqual(keychainEntry('Probe', '/tmp/probe-home/.data', '/tmp/probe-home/.data'), { service: 'Probe', account: 'default' });
  assert.equal(keychainEntry('Probe', '/tmp/probe-home/x/../.data/', '/tmp/probe-home/.data').account, 'default');
  assert.match(keychainEntry('Probe', '/tmp/probe-dev', '/tmp/probe-home/.data').account, /^data-/);
  assert.equal(keychainEntry('Probe', undefined, '/tmp/probe-home/.data').account, 'default');
});

test('a key that is not there is made once, written through the standard input and never in an argument', async () => {
  const security = fakeSecurity();
  const key = make(security);
  const made = await key.get(true);
  assert.equal(made.length, 32);
  assert.deepEqual(made, Buffer.alloc(32, 1));
  assert.equal(security.entries.size, 1);
  const hex = made.toString('hex');
  assert.ok(
    security.calls.every((call) => !call.args.join(' ').includes(hex)),
    'the key is in no argument',
  );
  assert.ok(security.calls.some((call) => call.input?.includes(hex)));
  assert.deepEqual(await key.get(true), made);
  assert.deepEqual(await key.get(false), made);
  assert.equal(security.calls.length, 3, 'a look and an add, then a look at each seal: reading is from memory');
});

test('a key that is there is read, by a new run too; reading without permission to make never makes one', async () => {
  const security = fakeSecurity();
  const first = await make(security).get(true);
  const second = await make(security, counter()).get(false);
  assert.deepEqual(second, first);
  const empty = fakeSecurity();
  await assert.rejects(make(empty).get(false), /not in the keychain any more/);
  assert.equal(empty.entries.size, 0);
  assert.deepEqual(
    empty.calls.map((call) => call.args[0]),
    ['find-generic-password'],
  );
});

test('two questions at once make one key', async () => {
  const security = fakeSecurity();
  const key = make(security);
  const [a, b, c] = await Promise.all([key.get(true), key.get(false), key.get(true)]);
  assert.deepEqual(a, b);
  assert.deepEqual(a, c);
  assert.equal(security.entries.size, 1);
  assert.equal(security.calls.filter((call) => call.args[0] === '-i').length, 1);
});

test('a keychain that refuses, a key that is not one and a keychain that will not keep it are said in words', async () => {
  await assert.rejects(make(fakeSecurity({ failFind: true })).get(true), /did not give this app's key \(security: the keychain is locked\)/);
  const changed = fakeSecurity();
  changed.entries.set(`${ENTRY.service}\u0000${ENTRY.account}`, 'hello');
  await assert.rejects(make(changed).get(false), /does not hold a key/);
  await assert.rejects(make(fakeSecurity({ failAdd: true })).get(true), /did not keep this app's key \(security: the keychain is read-only\)/);
  const silent = { run: async (args) => (args[0] === 'find-generic-password' ? { code: 44, stdout: '', stderr: '' } : { code: null, stdout: '', stderr: '' }) };
  await assert.rejects(make(silent).get(true), /did not keep this app's key \(exit code none\)/);
  const retry = fakeSecurity({ failFind: true });
  const key = make(retry);
  await assert.rejects(key.get(true));
  assert.equal(await key.get(true).catch(() => null), null, 'a failure is not remembered as an answer: the next call asks again');
  assert.equal(retry.calls.filter((call) => call.args[0] === 'find-generic-password').length, 2);
});

test('an entry another run made first is the key, and a vanishing one is an error', async () => {
  const security = fakeSecurity();
  let looks = 0;
  const racing = {
    run: async (args, input) => {
      if (args[0] === 'find-generic-password' && looks++ === 0) return { code: 44, stdout: '', stderr: '' };
      if (args[0] === '-i') await security.run(args, `add-generic-password -s "${ENTRY.service}" -a "${ENTRY.account}" -w ${'ab'.repeat(32)}\n`);
      return security.run(args, input);
    },
  };
  const key = await createToolKey({ run: racing.run, random: counter(), entry: ENTRY }).get(true);
  assert.deepEqual(key, Buffer.from('ab'.repeat(32), 'hex'));
  const gone = { run: async (args) => (args[0] === 'find-generic-password' ? { code: 44, stdout: '', stderr: '' } : { code: 45, stdout: '', stderr: 'exists' }) };
  await assert.rejects(createToolKey({ run: gone.run, random: counter(), entry: ENTRY }).get(true), /did not keep this app's key \(exists\)/);
});

test('a key kept in memory is put back in the keychain when its entry vanished and a secret is sealed, so a restart still reads it', async () => {
  const security = fakeSecurity();
  const key = make(security);
  const made = await key.get(true);
  security.entries.clear();
  assert.deepEqual(await key.get(false), made, 'reading a key from memory asks nothing');
  assert.equal(security.entries.size, 0);
  assert.deepEqual(await key.get(true), made, 'sealing again gives the same key');
  assert.equal(security.entries.size, 1);
  assert.deepEqual(await make(security, counter()).get(false), made, 'a new run (a restart) reads the key back');
  const calls = security.calls.length;
  await key.get(true);
  assert.equal(security.calls.length, calls + 1, 'with the entry there, a seal only looks at it');
});

test('putting the key back: an entry another run made meanwhile wins, and a keychain that will not keep it is said in words', async () => {
  const security = fakeSecurity();
  const key = make(security);
  await key.get(true);
  security.entries.set(`${ENTRY.service}\u0000${ENTRY.account}`, 'cd'.repeat(32));
  assert.deepEqual(await key.get(true), Buffer.from('cd'.repeat(32), 'hex'), 'an entry that is there is the key, and is not replaced');
  assert.equal(security.entries.get(`${ENTRY.service}\u0000${ENTRY.account}`), 'cd'.repeat(32));
  security.entries.clear();
  const refusing = { run: async (args, input) => (args[0] === '-i' ? { code: 1, stdout: '', stderr: 'read-only' } : security.run(args, input)) };
  const stuck = createToolKey({ run: refusing.run, random: counter(), entry: ENTRY });
  await assert.rejects(stuck.get(true), /did not keep this app's key \(read-only\)/);
});

test('a program is run with its input, and what it prints and its exit code come back', async () => {
  const echo = await runProgram(process.execPath, ['-e', 'process.stdin.pipe(process.stdout); process.stderr.write("err"); process.on("exit", () => { process.exitCode = 3; });'], 'hello', 10_000);
  assert.deepEqual(echo, { code: 3, stdout: 'hello', stderr: 'err' });
  const none = await runProgram(process.execPath, ['-e', 'process.stdout.write("x")'], null, 10_000);
  assert.deepEqual(none, { code: 0, stdout: 'x', stderr: '' });
});

test('a program that is not there, that closes its input, or that does not answer in time, answers with no exit code', async () => {
  const missing = await runProgram('/nonexistent/axiboard-probe-program', [], 'x', 10_000);
  assert.equal(missing.code, null);
  assert.match(missing.stderr, /ENOENT/);
  const deaf = await runProgram(process.execPath, ['-e', 'process.stdin.destroy(); process.stdout.write("ok")'], 'x'.repeat(1_000_000), 10_000);
  assert.equal(deaf.code, 0);
  const slow = await runProgram(process.execPath, ['-e', 'setTimeout(() => {}, 20000)'], null, 150);
  assert.equal(slow.code, null);
});

test('the real tool answers (or, where there is none, says it could not run)', async () => {
  const answer = await runSecurity(['-h'], null);
  assert.ok(answer.code === null || typeof answer.code === 'number');
  assert.equal(typeof answer.stderr, 'string');
});
