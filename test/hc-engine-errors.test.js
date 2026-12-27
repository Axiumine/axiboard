// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hc-engine.ts: no token or hash of one is in an error or the log, and answers that cannot be read.
const srcPaths = require('../testing/paths');
const { quiet, holdReconnects, HASH } = require('./helpers/hc-engine-rig');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { inspect } = require('node:util');

const { createHcEngine, frameBytes, KIND } = require(srcPaths.file('hc-engine'));

const { fakeCore, turns, soon, follow } = require('../testing/hc-fake-core');

const needsShell = { skip: process.platform === 'win32' && 'it needs /bin/sh' };

test('no hash of a token is in an error of herdr-core, nor in what it writes to its error output', needsShell, async (t) => {
  holdReconnects(t);
  const hash = 'a1b2'.repeat(16);
  const other = 'c3d4'.repeat(16).toUpperCase();
  const clean = 'not a hash: ' + 'a1b2'.repeat(15) + 'a1b';
  const core = fakeCore({
    onCall(msg) {
      if (msg.method !== 'terminal.list' || !core.calls.some((call) => call.method === 'terminal.list' && call.id !== msg.id)) return false;
      const error = { code: -32000, message: `refused ${hash}, ${hash} and ${clean}`, data: { kind: 'broken', list: [{ tokenHash: other }, 7, null] } };
      core.toEngine.write(frameBytes(0, KIND.DATA, Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error }))));
      return true;
    },
  });
  const engine = await createHcEngine({ connect: core.connect, log: quiet });
  await engine.list(); // establish that every terminal is known
  const error = await engine.list().then(
    () => null,
    (err) => err,
  );
  assert.equal(error.message, `refused [hash], [hash] and ${clean}`);
  assert.deepEqual([error.kind, error.data], ['broken', { kind: 'broken', list: [{ tokenHash: '[hash]' }, 7, null] }]);
  engine.close();

  // The real connection, to a program that writes something and ends.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hc-stderr-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const binary = path.join(dir, 'says-something');
  const token = `${'Zx-_'.repeat(10)}abc`;
  const variable = `AXIBOARD_MCP_TOKEN_${'0f'.repeat(16)}`;
  fs.writeFileSync(binary, `#!/bin/sh\nprintf '%s' 'labels: ${hash} ${other} ${variable}=${token.slice(0, 15)}' >&2\nsleep 0.1\nprintf '%s' '${token.slice(15)}' >&2\nsleep 0.1\n`, { mode: 0o755 });
  const warned = [];
  const started = createHcEngine({ binary, env: { PATH: '/usr/bin:/bin' }, log: { ...quiet, warn: (text) => warned.push(text) } });
  await assert.rejects(
    Promise.race([
      started,
      new Promise((_resolve, reject) => {
        setTimeout(() => reject(new Error('not in time')), 30000).unref();
      }),
    ]),
    /connection closed/,
  );
  assert.ok(warned.includes('[hc] herdr-core diagnostic withheld'), warned.join(' | '));
  for (const secret of [hash, other, token, variable]) assert.equal(warned.join().includes(secret), false);
});

/**
 * An engine whose calls named 'odd…' get the next of `answers`, as it is: the
 * text of a message, made from the call's id. `ask` follows such a call.
 */
async function engineWithAnswers(t, ...answers) {
  const asked = [];
  const core = fakeCore({
    onCall(msg) {
      if (!msg.method.startsWith('odd')) return false;
      asked.push(msg.id);
      const answer = answers.shift();
      if (answer) core.raw(answer(msg.id));
      return true;
    },
  });
  core.raw = (text) => core.toEngine.write(frameBytes(0, KIND.DATA, Buffer.from(text)));
  const engine = await createHcEngine({ connect: core.connect, log: quiet });
  t.after(() => engine.close());
  await engine.list();
  return { engine, core, asked, ask: (what = 'odd') => follow(engine._call(what), what) };
}

/** A message with an error, written by JSON.stringify: lone surrogates and control characters are escapes in it. */
const errorAnswer = (error) => (id) => JSON.stringify({ jsonrpc: '2.0', id, error });

test('what is hidden in an error never breaks the text around it', async (t) => {
  const before = {
    'an escape character': '\u001b',
    'a NUL': '\0',
    'a backspace': '\b',
    'a form feed': '\f',
    'the first half of a pair': '\ud83d',
    'the second half of a pair': '\udfff',
    'a delete character': '\x7f',
    'a backslash': '\\',
  };
  for (const [what, char] of Object.entries(before)) {
    await t.test(what, async (st) => {
      // Long enough to become a hash only together with the end of the escape.
      const almost = `${char}${HASH.slice(0, 60)} ${char}${HASH.slice(0, 63)}`;
      const { engine, ask } = await engineWithAnswers(
        st,
        errorAnswer({
          code: -32000,
          message: `refused ${char}${HASH}, ${HASH.toUpperCase()}${char} and ${almost}`,
          data: { kind: `${char}${HASH}`, [`${char}${HASH}`]: [[{ deep: { [HASH]: `${char}${HASH}` } }], almost], [char]: null },
        }),
      );
      const { error } = await ask()();
      assert.equal(error.message, `refused ${char}[hash], [hash]${char} and ${almost}`);
      assert.equal(error.kind, `${char}[hash]`);
      assert.deepEqual(error.data, {
        kind: `${char}[hash]`,
        [`${char}[hash]`]: [[{ deep: { '[hash]': `${char}[hash]` } }], almost],
        [char]: null,
      });
      assert.deepEqual((await follow(engine._call('probe'), 'a later call')()).value, {});
    });
  }
});

test('an error keeps its shape, and one that is not an object is an error too', async (t) => {
  const odd = '{"message":"m","data":{"__proto__":{"a":["' + HASH + '"]},"' + HASH + '":1,"n":[1.5,true,null,""]}}';
  const { ask } = await engineWithAnswers(t, (id) => `{"id":${id},"error":${odd}}`, errorAnswer(`refused ${HASH}`), errorAnswer([HASH]), errorAnswer(7), errorAnswer({ message: '' }), errorAnswer({ message: { text: HASH } }), errorAnswer({ message: 'm', data: HASH }));
  const { error } = await ask()();
  assert.equal(JSON.stringify(error.data), '{"__proto__":{"a":["[hash]"]},"[hash]":1,"n":[1.5,true,null,""]}');
  assert.equal(Object.getPrototypeOf(error.data), Object.prototype);
  for (const [message, data] of [['hc error'], ['hc error'], ['hc error'], ['hc error'], ['[object Object]'], ['m', '[hash]']]) {
    const { error: plain } = await ask()();
    assert.deepEqual([plain.message, plain.kind, plain.data], [message, undefined, data]);
  }
});

test('an error that cannot be cleaned ends its call without anything from it', async (t) => {
  const depth = 200_000;
  const { engine, ask } = await engineWithAnswers(
    t,
    (id) => `{"id":${id},"error":{"message":"secret ${HASH}","data":${'['.repeat(depth)}"${HASH}"${']'.repeat(depth)}}}`,
    (id) => `{"id":${id},"error":{"message":{"toString":"secret","valueOf":"${HASH}"},"data":{"kind":"secret"}}}`,
  );
  for (let i = 0; i < 2; i += 1) {
    const { error } = await ask()();
    assert.equal(error.message, "herdr-core's error could not be read");
    assert.deepEqual({ ...error }, {}, 'it has nothing else');
    assert.equal(error.cause, undefined);
    assert.deepEqual((await follow(engine._call('probe'), 'a later call')()).value, {});
  }
});

test('an answer that cannot be parsed ends its own call, says nothing of itself, and the others go on', async (t) => {
  const answers = {
    'a broken escape': (id) => `{"jsonrpc":"2.0","id":${id},"error":{"message":"secret \\u[hash]"}}`,
    'its id last, after others': (id) => `{"result":{"id":1,"list":[{"id":2}],"text":"\\"id\\":3, \\\\"},"note":"id","odd":\\x,"id" : ${id} }`,
    'cut short': (id) => `{"id":${id},"result":{"secret":"not the e`,
    'a raw control character': (id) => `{"id":${id},"result":"secret \n"}`,
    'something after its end': (id) => `{"id":${id},"result":"secret"} secret`,
    'something before its start': (id) => `secret {"id":${id},"result":"secret"}`,
    'cut in its id': (id) => `{"result":"secret","id":${id}`,
    'no id': () => '{"result": secret}',
    'not a message at all': () => 'secret',
    nothing: () => '',
    'a null': () => 'null',
    'a text': () => '"secret"',
    'a list': (id) => `[{"id":${id},"result":"secret"}]`,
  };
  for (const [what, answer] of Object.entries(answers)) {
    await t.test(what, async (st) => {
      const { engine, core, asked, ask } = await engineWithAnswers(st, null, answer, null);
      const [first, second, third] = [ask('odd 1'), ask('odd 2'), ask('odd 3')];
      await soon(() => asked.length === 3, 'the calls are sent');
      core.raw(JSON.stringify({ id: asked[2], result: { list: [HASH] } }));
      assert.deepEqual((await third()).value, { list: [HASH] }, 'a result is as it came');
      core.raw(JSON.stringify({ id: asked[0], result: null }));
      assert.equal((await first()).value, null);
      const { error } = await second();
      assert.equal(error.message, "herdr-core's answer could not be read");
      // It may have been a success: the core may have done what was asked.
      assert.deepEqual({ ...error }, { sent: true });
      assert.equal(error.cause, undefined);
      assert.deepEqual((await follow(engine._call('probe'), 'a later call')()).value, {});
      assert.equal(engine.isConnected(), true);
    });
  }
});

test('an answer that does not say whose it is never ends a call made after it, or one with an answer of its own', async (t) => {
  const { core, asked, ask } = await engineWithAnswers(t);
  core.raw('unreadable, and nobody waits');
  const early = [ask('odd 1'), ask('odd 2'), ask('odd 3')];
  await soon(() => asked.length === 3, 'the calls are sent');
  core.raw('unreadable');
  core.raw('unreadable too');
  await turns();
  const late = ask('odd 4');
  await soon(() => asked.length === 4, 'the last call is sent');
  core.raw(JSON.stringify({ id: asked[1], result: 'mine' }));
  assert.equal((await early[1]()).value, 'mine');
  for (const n of [0, 2]) assert.match((await early[n]()).error.message, /could not be read/);
  // Answers of calls that are over change nothing.
  for (const id of asked.slice(0, 3)) core.raw(JSON.stringify({ id, error: { message: 'too late' } }));
  core.raw(`{"id":${asked[0]},"result":broken}`);
  core.raw('{"jsonrpc":"2.0","method":"event","params":{broken}}'); // it is not an answer
  await turns();
  core.raw(JSON.stringify({ id: asked[3], result: 'last' }));
  assert.equal((await late()).value, 'last');
});

test('a start whose answer cannot be read may have started the program', async (t) => {
  for (const [answer, lost] of [
    [(id) => `{"id":${id},"result":{"address":`, true],
    [errorAnswer({ message: `\u001b${HASH}` }), false],
  ]) {
    const core = fakeCore({
      onCall(msg) {
        if (msg.method !== 'terminal.run') return false;
        core.toEngine.write(frameBytes(0, KIND.DATA, Buffer.from(answer(msg.id))));
        return true;
      },
    });
    const engine = await createHcEngine({ connect: core.connect, log: quiet });
    t.after(() => engine.close());
    const pty = engine.spawn('/bin/sh', [], { cwd: '/' });
    const exits = [];
    pty.onExit((info) => exits.push(info));
    await soon(() => exits.length === 1, 'the start fails');
    assert.deepEqual(exits, [{ exitCode: 1, signal: undefined, ...(lost && { lost: true }) }]);
  }
});

test('cold diagnostics keep only the terminal classification used for recovery', async (t) => {
  let kind = 'not_found';
  const core = fakeCore({
    onCall(msg, { fail }) {
      if (msg.method !== 'terminal.list') return false;
      fail(kind, 'private diagnostic text');
      return true;
    },
  });
  const engine = await createHcEngine({ connect: core.connect, log: quiet });
  t.after(() => engine.close());
  for (const expected of ['not_found', undefined]) {
    await assert.rejects(engine.list(), (err) => {
      assert.equal(err.message, 'herdr-core diagnostic withheld');
      assert.equal(err.kind, expected);
      assert.equal(err.data, undefined);
      return true;
    });
    kind = 'unrecognized private value';
  }
});

test('the first answer, a plain line, ends its call too', async () => {
  const answers = [
    ['herdr-core diagnostic withheld', (id) => JSON.stringify({ id, error: { message: `\u001b${HASH}` } })],
    ["herdr-core's answer could not be read", (id) => `{"id":${id},"result":{"framed":true,`],
    ['herdr-core diagnostic withheld', (id) => `{"id":${id},"error":{"message":{"toString":1,"valueOf":1}}}`],
  ];
  for (const [message, answer] of answers) {
    const core = fakeCore({ onCall: (msg) => core.toEngine.write(`${answer(msg.id)}\n`) || true });
    const { error } = await follow(createHcEngine({ connect: core.connect, log: quiet }), 'the connection')();
    assert.equal(error.message, message);
  }
});

test('plain lines that are not messages are left out, and end nothing', async () => {
  const core = fakeCore({
    onCall(msg) {
      if (msg.method === 'hello') core.toEngine.write('\nstarting\nnull\n7\n[]\n"id"\n');
      return false;
    },
  });
  const { value: engine } = await follow(createHcEngine({ connect: core.connect, log: quiet }), 'the connection')();
  assert.equal(engine.version, '0.1.21');
  engine.close();
});

// --- Tokens, in any error ---

test('the tokens of the started sessions are in no later error, however herdr-core writes them', async (t) => {
  // Its end, next to a hash, could be a part of it: tokens are removed first.
  const token = `${'Zx-_'.repeat(10)}abc`;
  const name = `AXIBOARD_MCP_TOKEN_${'0f'.repeat(16)}`;
  const { engine, core, asked, ask } = await engineWithAnswers(t);
  const pty = engine.spawn('/bin/sh', [], { cwd: '/', env: { [name]: token } });
  await soon(() => pty.channel !== null, 'it starts');
  const answer = async (error) => {
    const answered = ask();
    await soon(() => asked.length > 0, 'the call is sent');
    core.raw(JSON.stringify({ id: asked.shift(), error }));
    return (await answered()).error;
  };
  for (const char of ['', '\u001b', '\0', '\b', '\f', '\ud83d']) {
    const text = `${char}${token}${HASH} x${token}y ${HASH}${token} ${name}`;
    const shown = `${char}[token][hash] x[token]y [hash][token] AXIBOARD_MCP_TOKEN_[name]`;
    const error = await answer({ message: text, data: { kind: text, [text]: [{ [name]: token }] } });
    assert.equal(error.message, shown);
    assert.equal(error.kind, shown);
    assert.deepEqual(error.data, { kind: shown, [shown]: [{ 'AXIBOARD_MCP_TOKEN_[name]': '[token]' }] });
  }
  // Also once its program has ended, and when its value is all there is.
  pty.kill();
  await turns();
  assert.equal((await answer({ message: token })).message, '[token]');
});

test('a start that fails shows no token, whatever kind of error it is', async () => {
  const token = `${'Zx-_'.repeat(10)}abc`;
  const env = { [`AXIBOARD_MCP_TOKEN_${'0f'.repeat(16)}`]: token };
  for (const method of ['terminal.run', 'terminal.attach']) {
    for (const said of [`${token}${HASH}`, `\u001b${HASH}${token}`]) {
      const core = fakeCore({
        onCall(msg) {
          if (msg.method !== method) return false;
          const error = { message: `refused ${said} ${JSON.stringify(env)}`, data: { kind: said, env } };
          core.toEngine.write(frameBytes(0, KIND.DATA, Buffer.from(JSON.stringify({ id: msg.id, error }))));
          return true;
        },
      });
      const logged = [];
      const engine = await createHcEngine({ connect: core.connect, log: { ...quiet, error: (...args) => logged.push(...args) } });
      await engine.list();
      const pty = engine.spawn('/bin/sh', [], { cwd: '/', env });
      const out = [];
      const exits = [];
      pty.onData((text) => out.push(text));
      pty.onExit((info) => exits.push(info));
      await soon(() => exits.length === 1, 'the start fails');
      engine.close();
      const shown = inspect([out, logged], { depth: null, showHidden: true });
      assert.match(out.join(''), /refused/);
      assert.ok(logged.length > 0);
      for (const secret of [token, token.slice(0, 40), '0f0f', HASH]) assert.equal(shown.includes(secret), false, `${method}: ${secret}`);
    }
  }
});

test('a retained terminal seen only in the subscription keeps diagnostics private', async (t) => {
  const core = fakeCore({
    onCall(msg, { core, fail }) {
      if (msg.method === 'events.subscribe') {
        const result = { terminals: [{ address: 'ended-before-list' }], channel: 1 };
        core.toEngine.write(frameBytes(0, KIND.DATA, Buffer.from(JSON.stringify({ id: msg.id, result }))));
        return true;
      }
      if (msg.method !== 'probe') return false;
      fail('internal', 'private diagnostic text');
      return true;
    },
  });
  const engine = await createHcEngine({ connect: core.connect, log: quiet });
  t.after(() => engine.close());
  assert.deepEqual(await engine.list(), []);
  await assert.rejects(engine._call('probe'), /diagnostic withheld/);
});
