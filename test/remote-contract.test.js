// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a paired phone may call and hear, and how it says hello: the contract
// between the desktop (remote-api.js and the remote-* modules that allow()
// methods of their own) and the phone app. test/fixtures/remote-capabilities.json
// and remote-events.json were written from the desktop as it was before the
// contract became types (shared/src/remote); write them again (only
// when a method or an event is added on purpose, never renamed or removed)
// with:
//
//   REMOTE_CONTRACT_UPDATE=1 node --test test/remote-contract.test.js

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const nacl = require('tweetnacl');

// The desktop's modules, wherever the layout keeps them.
const paths = require('../testing/paths');
const desktop = (name) => require(paths.file(name));

const { createRemoteApi } = desktop('remote-api');
// The modules that allow() methods and events of their own when required (main.js requires them).
const REMOTE_MODULES = [
  'remote-agents',
  'remote-agents-profiles',
  'remote-agents-catalog',
  'remote-agents-knowledge',
  'remote-agents-ask',
  'remote-agents-learn',
  'remote-agents-package',
  'remote-agents-quality',
  'remote-agents-squads',
  'remote-agents-unattended',
  'remote-agents-branch',
  'remote-git-graph',
  'remote-worktrees',
  'remote-knowledge',
  'remote-lens',
  'remote-prompt-improver',
  'remote-settings',
  'remote-pull-requests',
  'remote-actions',
  'remote-gitlab',
  'remote-issues',
  'remote-process-usage',
  'remote-tasks',
  'remote-notifications',
  'remote-sent',
  'remote-external-apps',
  'remote-factory',
  'remote-first-steps',
  'remote-folder-files',
  'remote-activity',
  'remote-maintenance',
  'remote-installation',
  'remote-merge-queue',
  'remote-downloads',
  'remote-drafts',
  'remote-file-watch',
  'remote-genui',
  'remote-handoff',
  'remote-installers',
  'remote-local-model',
  'remote-merge-queue-dashboard',
  'remote-new-project',
  'remote-code',
  'remote-line-ends',
  'remote-overview',
  'remote-pinned-files',
  'remote-plan-move',
  'remote-session-folders',
  'remote-quick-open',
  'remote-repo-page',
  'remote-schedules',
  'remote-screen-yes',
  'remote-session-extras',
  'remote-shortcuts',
  'remote-speech',
  'remote-squad',
  'remote-voice',
];
for (const name of REMOTE_MODULES) desktop(name);
// Its methods come with what main gives it (app/handoff-wiring.ts).
desktop('remote-handoff').offerContinuation({ plan: async () => ({ error: '' }), write: async () => ({ error: '' }), launch: async () => ({ error: '' }), links: () => ({}) });
desktop('remote-restart').offerRestart({ launchKept: () => null });
desktop('remote-squad').offerSquadMessages(() => ({ error: '' }));
// And these with the app's dictation (main.ts).
desktop('remote-dictation').offerDictation({ open: () => null, isReady: async () => false });
desktop('remote-look-at-prompt').offerLookAtPrompt({ sessionOf: () => undefined });
desktop('remote-speech').offerEngines({}, {});
desktop('remote-installation').offerLog(() => '');
desktop('remote-first-steps').offerFirstSteps({});
desktop('remote-shortcuts').offerShortcuts({ shortcuts: {}, isMac: false });
desktop('remote-local-model').offerLocalModels({});
desktop('remote-voice').offerVoice({ board: { view: () => null }, plans: {}, turns: () => [], onListening() {}, addSink() {}, thinkers: {} });
desktop('remote-voice-plan').offerPlan({ board: { view: () => null }, acts: {}, addSink() {} });
desktop('remote-voice-said').offerSaying({ immediate: { turns: () => [] }, addSink() {}, log: { error() {} } });
const protocol = desktop('shared/src/remote-protocol');

const FIXTURES = path.join(__dirname, 'fixtures');
const CAPABILITIES = path.join(FIXTURES, 'remote-capabilities.json');
const EVENTS = path.join(FIXTURES, 'remote-events.json');
const HANDSHAKE = path.join(FIXTURES, 'remote-handshake.json');

/** Every method a phone may call: its number of parameters and how the desktop runs it. */
async function currentCapabilities() {
  let asked;
  const getHandler = (channel) => {
    asked = { kind: 'channel', channel };
    return { fn: () => null };
  };
  const localMethods = new Proxy(
    {},
    {
      get: (_, key) => {
        asked = { kind: 'local', channel: String(key) };
        return () => null;
      },
    },
  );
  const api = createRemoteApi({ getHandler, localMethods });
  const out = {};
  for (const method of api.capabilities()) {
    asked = null;
    // More parameters than any method takes: refused before any check, after the handler is found.
    const refused = await api.call(method, new Array(50).fill(null));
    assert.equal(refused.error, `Wrong parameters for ${method}`);
    const how = asked || { kind: 'run' };
    let arity = 0;
    while (arity < 50 && (await api.call(method, new Array(arity + 1).fill(null))).error !== `Wrong parameters for ${method}`) arity++;
    out[method] = { params: arity, kind: how.kind, ...(how.channel && how.channel !== method ? { channel: how.channel } : {}) };
  }
  return out;
}

/** What a device hears of its own dashboard and of the files it has open, sent to it alone and never to every phone (remote-merge-queue-dashboard.ts, remote-file-watch.ts, remote-code.ts). */
const SENT_TO_ONE = ['merge-queue-dashboard-data', 'merge-queue-dashboard-exit', 'open-file-changed', 'code-problems'];

/** The events phones hear: the built-in ones of remote-api.js and those allowEvent() adds. */
function currentEvents() {
  const names = new Set();
  const builtIn = /const EVENTS = new Set\(\[([\s\S]*?)]\)/.exec(fs.readFileSync(paths.file('remote-api.js'), 'utf8'));
  for (const m of builtIn[1].matchAll(/'([a-z0-9-]+)'/g)) names.add(m[1]);
  for (const name of REMOTE_MODULES) {
    const source = fs.readFileSync(paths.file(`${name}.js`), 'utf8');
    for (const m of source.matchAll(/allowEvent\(\s*'([a-z0-9-]+)'\s*\)/g)) names.add(m[1]);
  }
  const api = createRemoteApi({ getHandler: () => null });
  for (const name of names) assert.ok(api.forwardsEvent(name), name);
  for (const name of SENT_TO_ONE) assert.ok(!api.forwardsEvent(name), name);
  return [...names, ...SENT_TO_ONE].sort();
}

/** A handshake with fixed keys and nonces: the messages both ends send. */
function currentHandshake() {
  let seed = 1;
  const randomBytes = (n) => Uint8Array.from({ length: n }, () => (seed = (seed * 31 + 7) % 251));
  const fixedKeyPair = () => nacl.box.keyPair.fromSecretKey(randomBytes(32));
  const box = Object.assign((...args) => nacl.box(...args), nacl.box, { keyPair: Object.assign(fixedKeyPair, nacl.box.keyPair) });
  const fixed = { ...nacl, randomBytes, box };
  const p = protocol.createRemoteProtocol(fixed);
  const desktopKeys = fixedKeyPair();
  const deviceKeys = fixedKeyPair();
  const pairingCode = randomBytes(32);
  const out = {};
  for (const mode of ['auth', 'pair']) {
    const hello = p.phoneHello(deviceKeys, { mode, name: 'Phone' });
    const challenge = p.desktopChallenge(hello.message, desktopKeys);
    const proof = p.phoneAnswer(challenge.message, hello.state, { device: deviceKeys, desktopPublicKey: desktopKeys.publicKey, pairingCode: mode === 'pair' ? pairingCode : null });
    const verified = p.desktopVerifyProof(proof.message, challenge.state, desktopKeys);
    const frame = verified.channel.seal({ id: 1, result: ['a', 1, null] });
    out[mode] = {
      hello: hello.message,
      challenge: challenge.message,
      proof: proof.message,
      firstFrame: protocol.toBase64(frame),
      opened: proof.channel.open(frame),
    };
  }
  return out;
}

const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const write = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 1) + '\n');

if (process.env.REMOTE_CONTRACT_UPDATE) {
  test('write the remote contract goldens', async () => {
    write(CAPABILITIES, await currentCapabilities());
    write(EVENTS, currentEvents());
    write(HANDSHAKE, currentHandshake());
  });
} else {
  test('the protocol version stays 1: a phone of another version cannot say hello', () => {
    assert.equal(protocol.PROTOCOL_VERSION, 1);
  });

  test('a phone may call the same methods, with the same parameters, run the same way', async () => {
    assert.deepEqual(await currentCapabilities(), read(CAPABILITIES));
  });

  test('a phone hears the same events', () => {
    assert.deepEqual(currentEvents(), read(EVENTS));
  });

  // The typed contract the phone compiles against (shared/src/remote).
  const CONTRACT = path.join(__dirname, '../shared/src/remote');

  test('the remote contract lists the methods a phone may call', () => {
    const { REMOTE_METHODS } = require(path.join(CONTRACT, 'contract.ts'));
    assert.deepEqual([...REMOTE_METHODS], Object.keys(read(CAPABILITIES)).sort());
  });

  test('the remote contract gives each method the parameters the desktop checks', () => {
    const source = ['contract.ts', 'contract-files.ts', 'contract-forges.ts', 'contract-computer.ts', 'contract-agents.ts', ...['ask', 'catalog', 'knowledge', 'profiles', 'quality', 'squads', 'unattended'].map((part) => `contract-agents-${part}.ts`)]
      .map((file) => fs.readFileSync(path.join(CONTRACT, file), 'utf8'))
      .join('\n');
    // Where each method's parameters begin; they end at the first `]; result:` after that.
    const heads = [...source.matchAll(/^ {2}'?([\w-]+)'?: \{\s*params: \[/gm)];
    for (const [method, { params }] of Object.entries(read(CAPABILITIES))) {
      const head = heads.find(([, name]) => name === method);
      assert.ok(head, method);
      const [declared, rest] = source.slice(head.index + head[0].length).split(/];\s*result: /, 2);
      assert.ok(rest !== undefined, method);
      assert.equal((declared.match(/\bp\d+\??: /g) || []).length, params, method);
    }
  });

  test('the remote contract lists the events a phone hears', () => {
    const { REMOTE_EVENTS } = require(path.join(CONTRACT, 'events.ts'));
    assert.deepEqual([...REMOTE_EVENTS], read(EVENTS));
  });

  test('a handshake with fixed keys and nonces sends the same messages', () => {
    assert.deepEqual(currentHandshake(), read(HANDSHAKE));
  });
}
