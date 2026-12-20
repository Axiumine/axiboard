// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A paired phone does what the Factory tab does, and the engine keeps every rule of its own: these tests bind remote-factory.ts to the
// real engine (the rig of the factory's wiring: real engine, stage runner, store and job files, scripted git, gh and shell) and call the
// phone's methods through createRemoteApi. What the engine refuses, it refuses the phone with its own words.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const paths = require('../testing/paths');
const { GITHUB, SETTINGS, enable, rig, saveOther } = require('../testing/factory-wiring-rig');

const { createRemoteApi } = require(paths.file('remote-api'));
const { FactoryStore } = require(paths.file('src/main/factory/store'));

const TYPED = 'Type the name of the project to confirm.';
const MERGE_LOCKED = 'Wait for 10 merged jobs before merging alone.';
const WHEN = '2026-12-18T09:00:00.000Z';

/** The phone's API over the handlers the rig's factory registered (what main.ts hands the remote API). */
const phoneOf = (r) => createRemoteApi({ getHandler: (channel) => { const fn = r.ipc.handlers.get(channel); return fn ? { fn } : null; } });

/** A phone with its calls spelled short: `ask('factory-action', 'p1', {...})` is the call itself, its result or its error. */
function phoneWith(r) {
  const api = phoneOf(r);
  const call = async (method, ...params) => api.call(method, params);
  const act = async (action) => { const answer = await call('factory-action', 'p1', action); return answer.result ?? { rejected: answer.error }; };
  const state = async () => (await call('get-factory-state', 'p1')).result;
  return { api, call, act, state };
}

/** `count` jobs the project has merged. */
function merged(r, count) {
  for (let i = 1; i <= count; i += 1) saveOther(r, String(i), 'merged');
}

/** An enabled project that works to the pull request, with the consents that level stands on. */
function atLevel(r, autonomy, extra = {}) {
  const settings = r.store.settings('p1');
  r.store.saveSettings('p1', { ...settings, ...extra, enabled: true, enabledAt: WHEN, autonomy, autopilotConsentAt: WHEN, folders: SETTINGS.folders, defaultFolder: '/repo' });
}

/** A change of the level as the phone makes it: from the level it saw, which is the engine's now. */
async function seeing(phone, change) {
  return phone.act({ op: 'autonomy', from: (await phone.state()).autonomy, ...change });
}

test('a phone turns the factory on with the consent of the tab, and the engine records it', async (t) => {
  const r = rig(t);
  const phone = phoneWith(r);
  assert.equal((await phone.state()).enabled, false);
  assert.deepEqual(await phone.act({ op: 'consent', what: 'enable' }), { ok: true });
  const state = await phone.state();
  assert.equal(state.enabled, true);
  assert.equal(typeof state.settings.enabledAt, 'string');
  assert.deepEqual(await phone.act({ op: 'revoke', what: 'enable' }), { ok: true });
  assert.equal((await phone.state()).settings.enabledAt, undefined);
});

test('a phone cannot raise the autonomy to merging alone without the typed name and ten merged jobs: the engine says why', async (t) => {
  const r = rig(t);
  const phone = phoneWith(r);
  await enable(r);
  assert.deepEqual(await seeing(phone, { to: 'merge'  }), { error: TYPED });
  assert.deepEqual(await seeing(phone, { to: 'merge', typed: 'alpha'  }), { error: TYPED });
  assert.deepEqual(await seeing(phone, { to: 'merge', typed: 'Alpha'  }), { error: MERGE_LOCKED });
  merged(r, 9);
  assert.deepEqual(await seeing(phone, { to: 'merge', typed: 'Alpha'  }), { error: MERGE_LOCKED });
  assert.notEqual((await phone.state()).autonomy, 'merge');
  saveOther(r, '10', 'merged');
  const raised = await seeing(phone, { to: 'merge', typed: 'Alpha'  });
  assert.deepEqual([raised.ok, raised.autonomy.to, raised.jobs], [true, 'merge', []]);
  const state = await phone.state();
  assert.equal(state.autonomy, 'merge');
  assert.equal(typeof state.settings.mergeConsentAt, 'string');
});

test('a phone cannot give the consent to merge alone with another name, nor the one to work without branch protection', async (t) => {
  const r = rig(t);
  const phone = phoneWith(r);
  await enable(r);
  for (const what of ['merge', 'unprotected']) {
    assert.deepEqual(await phone.act({ op: 'consent', what }), { error: TYPED }, what);
    assert.deepEqual(await phone.act({ op: 'consent', what, typed: 'Beta' }), { error: TYPED }, what);
  }
  assert.equal((await phone.state()).settings.mergeConsentAt, undefined);
  assert.deepEqual(await phone.act({ op: 'consent', what: 'merge', typed: 'Alpha' }), { ok: true });
  assert.deepEqual(await phone.act({ op: 'consent', what: 'unprotected', typed: 'Alpha' }), { ok: true });
  const { settings } = await phone.state();
  assert.deepEqual([typeof settings.mergeConsentAt, typeof settings.unprotectedConsentAt], ['string', 'string']);
  assert.deepEqual(await phone.act({ op: 'revoke', what: 'unprotected' }), { ok: true });
  assert.equal((await phone.state()).settings.unprotectedConsentAt, undefined);
});

test('a phone that lowers the autonomy from merging alone takes the consents back, as the tab does, and the open jobs go back to a pull request', async (t) => {
  const r = rig(t);
  const phone = phoneWith(r);
  merged(r, 10);
  await enable(r);
  assert.equal((await seeing(phone, { to: 'merge', typed: 'Alpha'  })).ok, true);
  saveOther(r, '11', 'build');
  r.store.saveJob({ ...r.store.listJobs('p1').find((job) => job.id === '0011-other'), level: 'merge' });
  const lowered = await phone.act({ op: 'autonomy', to: 'pr' });
  assert.deepEqual([lowered.ok, lowered.autonomy], [true, { from: 'merge', to: 'pr' }]);
  const state = await phone.state();
  assert.equal(state.settings.mergeConsentAt, undefined);
  assert.equal(state.autonomy, 'pr');
  assert.equal(state.jobs.find((job) => job.id === '0011-other').level, 'pr');
  // A step down asks for nothing, and one more step down leaves the autopilot's consent too.
  assert.equal((await phone.act({ op: 'autonomy', to: 'assisted' })).ok, true);
  assert.equal((await phone.state()).settings.autopilotConsentAt, undefined);
  // Taking the consent back is the same path.
  assert.equal((await seeing(phone, { to: 'merge', typed: 'Alpha'  })).ok, true);
  assert.deepEqual(await phone.act({ op: 'revoke', what: 'merge' }), { ok: true });
  assert.equal((await phone.state()).autonomy, 'pr');
});

test('a phone that queues work names a level and a folder: the level is held to the autonomy and to the ten merged jobs, the folder to the project\'s', async (t) => {
  const r = rig(t);
  const phone = phoneWith(r);
  await enable(r);
  await phone.act({ op: 'pause', on: true });
  const enqueue = (extra) => phone.act({ op: 'enqueue', keys: ['todo:t1'], ...extra });
  assert.deepEqual(await enqueue({ level: 'merge' }), { error: 'Merging alone needs your typed consent in the Factory settings.' });
  assert.deepEqual(await enqueue({ folder: '/etc' }), { error: "That folder is not one of the project's folders." });
  assert.deepEqual(await enqueue({ level: 'merge', folder: '/etc' }), { error: 'Merging alone needs your typed consent in the Factory settings.' });
  atLevel(r, 'merge', { mergeConsentAt: WHEN, level: 'merge' });
  assert.deepEqual(await enqueue({ level: 'merge' }), { error: MERGE_LOCKED });
  assert.equal(r.store.listJobs('p1').length, 0, 'nothing was queued');
  // A phone that names no level (an older one) never merges alone, whatever the project's level.
  const old = await enqueue({});
  assert.equal(old.ok, true);
  assert.equal(r.store.listJobs('p1')[0].level, 'pr');
  assert.equal(r.store.listJobs('p1')[0].folder, '/repo');
  // Ten merged jobs open the level to a phone that asks for it, in another folder of the project.
  merged(r, 10);
  r.store.saveJob({ ...r.store.listJobs('p1')[0], stage: 'merged' });
  assert.equal((await enqueue({ level: 'merge', folder: '/second' })).ok, true);
  const [asked] = r.store.listJobs('p1').filter((job) => job.level === 'merge');
  assert.deepEqual([asked.folder, asked.level], ['/second', 'merge']);
});

test('a phone marks work at the level that merges alone, and takes the mark back', async (t) => {
  const r = rig(t);
  const phone = phoneWith(r);
  await enable(r);
  atLevel(r, 'merge', { mergeConsentAt: WHEN, level: 'merge' });
  assert.equal((await phone.state()).autonomy, 'merge');
  assert.deepEqual(await phone.act({ op: 'mark', key: 'todo:t1', on: true }), { ok: true });
  assert.deepEqual((await phone.state()).marks, ['todo:t1']);
  assert.deepEqual(await phone.act({ op: 'mark', key: 'todo:t1', on: false }), { ok: true });
  assert.deepEqual((await phone.state()).marks, []);
});

test('a phone gives a provider the consent only where the provider can run: the engine says why not', async (t) => {
  const r = rig(t);
  const phone = phoneWith(r);
  await enable(r);
  const codex = await phone.act({ op: 'provider-consent', provider: 'codex', on: true });
  assert.match(codex.error, /^Codex cannot run stages on this computer: /);
  assert.equal((await phone.state()).settings.providerConsents?.codex, undefined);
  const refused = await phone.act({ op: 'provider-consent', provider: 'opencode', on: true });
  assert.deepEqual(refused, { error: 'Turn on "Offer OpenCode (experimental)" for this project first.' });
  assert.deepEqual(await phone.act({ op: 'opencode-offered', on: true }), { ok: true });
  assert.equal((await phone.state()).settings.opencodeOffered, true);
  assert.deepEqual(await phone.act({ op: 'provider-consent', provider: 'opencode', on: true }), { ok: true });
  assert.equal(typeof (await phone.state()).settings.providerConsents.opencode, 'string');
  // Turning the offer off takes the consent back first.
  assert.deepEqual(await phone.act({ op: 'opencode-offered', on: false }), { ok: true });
  const { settings } = await phone.state();
  assert.deepEqual([settings.opencodeOffered, settings.providerConsents?.opencode], [undefined, undefined]);
  // Taking a consent back that was never given is allowed too.
  assert.deepEqual(await phone.act({ op: 'provider-consent', provider: 'codex', on: false }), { ok: true });
});

test('a phone trusts a bot by the exact login GitHub shows, and nothing else', async (t) => {
  const r = rig(t);
  const phone = phoneWith(r);
  const refusal = { error: 'This is not the login of a GitHub account or bot.' };
  for (const login of ['not a login', 'sentry[bot', '-dash', 'dash-', 'a/b', 'x'.repeat(40)]) assert.deepEqual(await phone.act({ op: 'trust-bot', login }), refusal, login);
  assert.deepEqual(await phone.act({ op: 'trust-bot', login: 'sentry[bot]' }), { ok: true });
  assert.deepEqual(await phone.act({ op: 'trust-bot', login: 'sentry[bot]' }), { ok: true });
  assert.equal((await phone.state()).settings.trustedBots.filter((login) => login === 'sentry[bot]').length, 1);
});

test('a phone says it looked, and the report of what happened while it was away starts again from now', async (t) => {
  const r = rig(t);
  const phone = phoneWith(r);
  saveOther(r, '1', 'merged');
  const before = await phone.state();
  assert.deepEqual(before.report.merged.map((job) => job.jobId), ['001-other']);
  assert.equal(before.settings.seenAt, undefined);
  assert.deepEqual(await phone.act({ op: 'seen' }), { ok: true });
  const after = await phone.state();
  assert.equal(after.settings.seenAt, '2026-12-18T10:00:00.000Z');
  assert.equal(after.report, undefined);
  assert.notEqual(after.rev, before.rev);
});

test('a phone saves the settings of the form: the engine fits the numbers and answers what it kept, and no patch of the phone enables, consents or raises', async (t) => {
  const r = rig(t);
  const phone = phoneWith(r);
  const saved = (await phone.call('save-factory-settings', 'p1', { ...SETTINGS, concurrency: 99, dailyJobs: -3, maxRounds: 1000, quotaPausePercent: 0 })).result;
  assert.equal(saved.ok, true);
  assert.deepEqual([saved.settings.dailyJobs, saved.settings.maxRounds, saved.settings.quotaPausePercent], [1, 5, 10]);
  assert.equal(saved.settings.concurrency, saved.settings.maxConcurrency);
  assert.deepEqual(saved.settings.folders['/repo'].checkCommand, 'npm test');
  assert.deepEqual((await phone.state()).settings, saved.settings);
  // What a patch may never carry is refused before the engine hears of it.
  const writes = t.mock.method(FactoryStore.prototype, 'saveSettings');
  const kept = r.store.settings('p1');
  for (const patch of [{ enabled: true }, { enabledAt: WHEN }, { mergeConsentAt: WHEN }, { autopilotConsentAt: WHEN }, { autonomy: 'merge' }, { level: 'merge' }, { autopilot: true }, { paused: true }, { opencodeOffered: true }, { providerConsents: { codex: WHEN } }]) {
    assert.equal((await phone.call('save-factory-settings', 'p1', patch)).error, 'Wrong parameter 2 for save-factory-settings', JSON.stringify(patch));
  }
  assert.equal(writes.mock.callCount(), 0, 'the engine never saw a patch of those');
  assert.deepEqual(r.store.settings('p1'), kept);
});

test('a phone checks a folder of the project, and only one', async (t) => {
  const r = rig(t);
  const phone = phoneWith(r);
  await enable(r);
  const checked = (await phone.call('factory-preflight', 'p1', '/repo')).result;
  assert.deepEqual([checked.ok, checked.local, checked.maxLevel], [true, true, 'pr']);
  assert.equal((await phone.call('factory-preflight', 'p1', '/second')).result.local, true);
  assert.deepEqual(await phone.call('factory-preflight', 'p1', '/etc'), { result: { error: "That folder is not one of the project's folders." } });
  assert.deepEqual(await phone.call('factory-preflight', 'nope', '/repo'), { result: { error: 'There is no such project.' } });
});

test('Axiboard\'s own repository never merges alone, whoever asks: the preflight a phone reads caps it at the pull request', async (t) => {
  const answer = (args) => {
    const joined = args.join(' ');
    if (args[0] === 'repo') return { stdout: JSON.stringify({ nameWithOwner: 'x/y', mergeCommitAllowed: true, viewerPermission: 'WRITE' }), stderr: '', code: 0 };
    if (joined.includes('/protection')) return { stdout: JSON.stringify({ required_pull_request_reviews: {} }), stderr: '', code: 0 };
    return { stdout: JSON.stringify({ check_runs: [] }), stderr: '', code: 0 };
  };
  const levelOf = async (target) => {
    const r = rig(t, { target, gh: answer });
    await r.ipc.invoke('save-factory-settings', 'p1', SETTINGS);
    const { result } = await phoneWith(r).call('factory-preflight', 'p1', '/repo');
    return [result.maxLevel, result.items.some((item) => item.key === 'own-repo')];
  };
  assert.deepEqual(await levelOf({ ...GITHUB, owner: 'someone', repo: 'else' }), ['merge', false], 'another repository may merge alone');
  assert.deepEqual(await levelOf({ ...GITHUB, owner: 'Axiumine', repo: 'axiboard' }), ['pr', true], 'Axiboard\'s own does not');
});

test('a phone reads the files of a job from the job\'s folder: the names, a text, its tail, and a cut for what is too long', async (t) => {
  const r = rig(t);
  const phone = phoneWith(r);
  const dir = path.join(r.dataDir, 'factory', 'jobs', 'p1', '001-add');
  fs.mkdirSync(path.join(dir, 'round-1'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'spec.md'), '# The spec\n');
  fs.writeFileSync(path.join(dir, 'round-1', 'checks.md'), 'checks\n');
  fs.writeFileSync(path.join(dir, 'build.log'), 'one\ntwo\nthree\nfour');
  fs.writeFileSync(path.join(dir, 'big.log'), 'a'.repeat(1_000_050));
  const read = async (name, options) => (await phone.call('read-factory-job-file', 'p1', '001-add', name, ...(options ? [options] : []))).result;
  assert.deepEqual(await read(''), { names: ['big.log', 'build.log', 'round-1/checks.md', 'spec.md'], text: null });
  assert.deepEqual((await read('spec.md')).text, '# The spec\n');
  assert.deepEqual((await read('round-1/checks.md')).text, 'checks\n');
  assert.equal((await read('missing.md')).text, null);
  assert.deepEqual(await read('build.log', { tail: 12 }), { names: (await read('')).names, text: 'three\nfour', truncated: true });
  const whole = await read('big.log');
  assert.deepEqual([whole.text.length, whole.truncated], [1_000_000, true]);
  assert.equal((await phone.call('read-factory-job-file', 'p1', '../x', 'spec.md')).error, 'Wrong parameter 2 for read-factory-job-file');
  assert.equal((await phone.call('read-factory-job-file', 'p1', '001-add', '../spec.md')).error, 'Wrong parameter 3 for read-factory-job-file');
});

test('a phone that lists the work reads it from the plan, and gets no text of it', async (t) => {
  const r = rig(t);
  const phone = phoneWith(r);
  const items = (await phone.call('get-factory-work-items', 'p1', 'todo')).result;
  assert.deepEqual(items.map((item) => item.key), ['todo:t1']);
  assert.equal('body' in items[0], false);
  assert.deepEqual((await phone.call('get-factory-work-items', 'p1', 'issue')).result, []);
});
