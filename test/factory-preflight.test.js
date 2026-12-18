// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { preflight } = require(srcPaths.file('src/main/factory/preflight'));

const FOLDER = '/work/app';

function settings(over = {}, folder = { checkCommand: 'npm test' }) {
  return { unprotectedConsentAt: undefined, folders: { [FOLDER]: folder }, ...over };
}

/** Fakes for the GitHub calls; a value that is an Error is thrown. */
function setup({ repo = 'acme/app', meta, protection = true, claude = '/bin/claude', sign = true, failing = [], own = null } = {}) {
  const calls = [];
  const answer = (value) => {
    if (value instanceof Error) throw value;
    return value;
  };
  const github = {
    repoMeta: async (r) => {
      calls.push(['repoMeta', r]);
      return answer(meta ?? { nameWithOwner: 'acme/app', mergeCommitAllowed: true, canWrite: true });
    },
    baseProtection: async (r, base) => {
      calls.push(['baseProtection', r, base]);
      return answer(protection);
    },
    failingChecks: async (r, base) => {
      calls.push(['failingChecks', r, base]);
      return answer(failing);
    },
  };
  const canSign = async (folder) => {
    calls.push(['canSign', folder]);
    return answer(sign);
  };
  return { calls, deps: { github, repoOf: async () => repo, findClaude: () => claude, canSign, ownRepo: own } };
}

const run = (s, deps) => preflight({ projectId: 'p', folder: FOLDER, settings: s }, deps);
const byKey = (result, key) => result.items.find((i) => i.key === key);

test('a protected base on GitHub with everything in place is ok up to merge', async () => {
  const { deps, calls } = setup();
  const result = await run(settings({}, { checkCommand: 'npm test', baseBranch: 'trunk' }), deps);
  assert.equal(result.ok, true);
  assert.equal(result.local, false);
  assert.equal(result.maxLevel, 'merge');
  assert.equal(result.repo, 'acme/app');
  assert.deepEqual(result.items.map((i) => i.key), ['gh', 'write', 'merge-commits', 'protection', 'signing', 'base-checks', 'check', 'claude']);
  assert.ok(result.items.every((i) => i.ok));
  assert.deepEqual(calls[1], ['baseProtection', 'acme/app', 'trunk']);
  assert.deepEqual(calls.slice(2), [['canSign', FOLDER], ['failingChecks', 'acme/app', 'trunk']]);
  assert.match(byKey(result, 'protection').text, /requires pull requests/);
});

test('the base branch defaults to main and a missing folder entry has no check command', async () => {
  const { deps, calls } = setup();
  const result = await run(settings({ folders: {} }), deps);
  assert.deepEqual(calls[1], ['baseProtection', 'acme/app', 'main']);
  assert.equal(byKey(result, 'check').ok, false);
  assert.equal(result.ok, false);
});

test('an unprotected base without consent gives no level and says to confirm in the settings', async () => {
  const { deps } = setup({ protection: false });
  const result = await run(settings(), deps);
  assert.equal(result.ok, false);
  assert.equal(result.maxLevel, null);
  assert.match(byKey(result, 'protection').text, /Factory settings/);
  assert.equal(byKey(result, 'protection').ok, false);
});

test('a base that the plan cannot protect says so, and the consent lets jobs go up to a pull request', async () => {
  const { deps } = setup({ protection: null });
  const without = await run(settings(), deps);
  assert.equal(without.ok, false);
  assert.equal(without.maxLevel, null);
  assert.equal(byKey(without, 'protection').ok, false);
  assert.match(byKey(without, 'protection').text, /cannot be protected on this GitHub plan.*confirm the risk in the Factory settings/);
  const consented = await run(settings({ unprotectedConsentAt: '2026-12-18T10:00:00.000Z' }), deps);
  assert.equal(consented.ok, true);
  assert.equal(consented.maxLevel, 'pr');
  assert.equal(byKey(consented, 'protection').ok, true);
  assert.match(byKey(consented, 'protection').text, /cannot be protected on this GitHub plan.*you accepted the risk, so jobs stop at a pull request/);
});

test('an unprotected base with consent goes up to a pull request', async () => {
  const { deps } = setup({ protection: false });
  const result = await run(settings({ unprotectedConsentAt: '2026-12-18T10:00:00.000Z' }), deps);
  assert.equal(result.ok, true);
  assert.equal(result.maxLevel, 'pr');
  assert.equal(byKey(result, 'protection').ok, true);
});

test('no write access and no merge commits are blocking', async () => {
  const { deps } = setup({ meta: { nameWithOwner: 'acme/app', mergeCommitAllowed: false, canWrite: false } });
  const result = await run(settings(), deps);
  assert.equal(result.ok, false);
  assert.equal(byKey(result, 'write').ok, false);
  assert.equal(byKey(result, 'merge-commits').ok, false);
  assert.equal(byKey(result, 'gh').ok, true);
});

test('gh failing marks what depends on it as not checked', async () => {
  const { deps } = setup({ meta: new Error('gh repo view failed: no login'), protection: new Error('boom') });
  const result = await run(settings(), deps);
  assert.equal(result.ok, false);
  assert.equal(result.maxLevel, null);
  assert.match(byKey(result, 'gh').text, /no login/);
  assert.match(byKey(result, 'write').text, /Not checked/);
  assert.match(byKey(result, 'merge-commits').text, /Not checked/);
  assert.match(byKey(result, 'protection').text, /boom/);
});

test('a thrown value that is not an Error is read as text', async () => {
  const { deps } = setup({ meta: new Error('x') });
  deps.github.repoMeta = async () => {
    throw 'plain';
  };
  assert.match(byKey(await run(settings(), deps), 'gh').text, /plain/);
});

test('claude missing is blocking', async () => {
  const { deps } = setup({ claude: null });
  const result = await run(settings(), deps);
  assert.equal(result.ok, false);
  assert.equal(byKey(result, 'claude').ok, false);
});

test('a folder without a GitHub remote is local, ends at a branch and needs only claude and a check command', async () => {
  const { deps, calls } = setup({ repo: null });
  const result = await run(settings(), deps);
  assert.deepEqual(result, {
    ok: true,
    local: true,
    maxLevel: 'pr',
    repo: null,
    items: [
      { key: 'remote', ok: true, text: result.items[0].text },
      { key: 'signing', ok: true, text: result.items[1].text },
      { key: 'check', ok: true, text: 'The checks run with: npm test' },
      { key: 'claude', ok: true, text: 'Claude Code found at /bin/claude.' },
    ],
  });
  assert.deepEqual(calls, [['canSign', FOLDER]]);
});

test('a local folder is not ok without a check command or without claude', async () => {
  const noCheck = await run(settings({}, { checkCommand: '  ' }), setup({ repo: null }).deps);
  assert.equal(noCheck.ok, false);
  assert.equal(noCheck.local, true);
  const noClaude = await run(settings(), setup({ repo: null, claude: null }).deps);
  assert.equal(noClaude.ok, false);
});

test('a key that cannot sign without a prompt is blocking, on GitHub and in a local folder', async () => {
  for (const repo of ['acme/app', null]) {
    const result = await run(settings(), setup({ repo, sign: false }).deps);
    assert.equal(result.ok, false);
    assert.equal(byKey(result, 'signing').ok, false);
    assert.equal(byKey(result, 'signing').blocking, undefined);
    assert.match(byKey(result, 'signing').text, /unlock it/);
  }
});

test('a signing probe that throws is not checked and blocks', async () => {
  const github = await run(settings(), setup({ sign: new Error('ssh-keygen is missing') }).deps);
  assert.equal(github.ok, false);
  assert.match(byKey(github, 'signing').text, /Not checked.*ssh-keygen is missing/);
  const local = await run(settings(), setup({ repo: null, sign: new Error('x') }).deps);
  assert.equal(byKey(local, 'signing').ok, false);
});

test('a failing check on the base is a note that does not block', async () => {
  const result = await run(settings(), setup({ failing: ['lint', 'tests'] }).deps);
  assert.equal(result.ok, true);
  assert.equal(result.maxLevel, 'merge');
  assert.deepEqual(byKey(result, 'base-checks'), { key: 'base-checks', ok: false, blocking: false, text: byKey(result, 'base-checks').text });
  assert.match(byKey(result, 'base-checks').text, /main has failing checks \(lint, tests\)/);
  const green = byKey(await run(settings(), setup().deps), 'base-checks');
  assert.deepEqual([green.ok, green.blocking], [true, false]);
  assert.match(green.text, /no failing check/);
});

test('checks of the base that gh cannot read are not checked and do not block', async () => {
  const result = await run(settings(), setup({ failing: new Error('HTTP 502') }).deps);
  assert.equal(result.ok, true);
  assert.equal(byKey(result, 'base-checks').blocking, false);
  assert.match(byKey(result, 'base-checks').text, /Not checked.*HTTP 502/);
});

test("Axiboard's own repository never goes past a pull request", async () => {
  const merge = await run(settings(), setup({ own: 'Acme/App' }).deps);
  assert.equal(merge.maxLevel, 'pr');
  assert.equal(merge.ok, true);
  assert.deepEqual(byKey(merge, 'own-repo'), { key: 'own-repo', ok: true, text: "Merging alone is off for Axiboard's own repository in this version." });
  const onHost = await run(settings(), setup({ repo: 'git.example.com/acme/app', own: 'acme/app' }).deps);
  assert.equal(onHost.maxLevel, 'pr');
  const risk = await run(settings({ unprotectedConsentAt: '2026-12-18T10:00:00.000Z' }), setup({ protection: false, own: 'acme/app' }).deps);
  assert.equal(risk.maxLevel, 'pr');
  const stopped = await run(settings(), setup({ protection: false, own: 'acme/app' }).deps);
  assert.equal(stopped.maxLevel, null);
  assert.equal(stopped.ok, false);
});

test('another repository, or an unknown own repository, keeps the level', async () => {
  for (const own of ['acme/other', null]) {
    const result = await run(settings(), setup({ own }).deps);
    assert.equal(result.maxLevel, 'merge');
    assert.equal(byKey(result, 'own-repo'), undefined);
  }
});
