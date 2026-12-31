// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a paired device sees of the agents (src/main/remote-agents.ts): only those that are active and approved, never
// their instructions, permissions or accounts, and a check before a start that names no account of the computer.
const test = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { link } = require('./helpers/agent-profiles-world');
const { offeredWorld } = require('./helpers/offered-agents');

const { createRemoteApi } = require(srcPaths.file('src/main/remote-api.ts'));
require(srcPaths.file('src/main/remote-agents.ts'));

const api = createRemoteApi({ getHandler: () => null });
const ask = async (method, params = []) => (await api.call(method, params, null)).result;
const GONE = { error: 'This agent cannot be used. Read the list of the agents again.' };
// nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_secret -- a made-up sentence that must not reach the phone, not a credential
const SECRET = 'Never say the password is swordfish.';

/** An agent that can be used, one that is archived and one the user has not approved. */
function world(given) {
  const made = offeredWorld(given);
  const { agents } = made;
  const writer = agents.create({ name: 'Test writer', role: 'Writes tests', cli: 'claude', model: 'opus', effort: 'high', instructions: SECRET, permissions: { permissionMode: 'bypassPermissions' } });
  const old = agents.create({ name: 'Old one' });
  agents.setStatus(old.id, 'archived');
  const draft = agents.create({ name: 'Draft one' });
  agents.store.save({ ...agents.store.get(draft.id), approved: false });
  return { ...made, writer, old, draft };
}

test('before the app offers its agents, a device is given none', async () => {
  assert.deepEqual(await ask('get-agents'), { agents: [] });
  assert.deepEqual(await ask('get-agent-page', ['x']), GONE);
  assert.deepEqual(await ask('check-agent-start', [{ profileId: 'x', projectId: null, projectPath: '/p' }]), GONE);
  assert.deepEqual(await ask('get-agent-defaults', ['p1']), { project: null, tracks: {} });
});

test('the list has only the agents that can be started, with nothing of what they are told or may do', async () => {
  const { writer, open } = world();
  const before = await ask('get-agents');
  assert.deepEqual(before, { agents: [{ id: writer.id, name: 'Test writer', slug: 'test-writer', role: 'Writes tests', cli: 'claude', icon: 'sparkle', color: 'indigo', running: 0 }] });
  open.push({ sessionId: 's1', attention: false });
  assert.doesNotMatch(JSON.stringify(before), /swordfish|bypass|permission|instructions/i);
});

test('a page has the model and effort and the sessions, newest first, and counts those at work', async () => {
  const { writer, agents, open } = world();
  for (const [sessionId, more] of [
    ['2026-01-01', {}],
    ['2026-01-02', { how: 'called', choices: null }],
  ]) {
    agents.store.links.linkSession(link(sessionId, writer.id, more));
  }
  open.push({ sessionId: '2026-01-02', attention: true });
  const page = await ask('get-agent-page', [writer.id]);
  assert.deepEqual([page.agent.model, page.agent.effort, page.agent.running, page.total], ['opus', 'high', 1, 2]);
  assert.deepEqual(page.sessions[0], { sessionId: '2026-01-02', title: '', projectId: 'p1', how: 'called', startedAt: '2026-01-02', running: true, attention: true, cli: null });
  assert.deepEqual(Object.keys(page.sessions[1]).sort(), ['attention', 'cli', 'how', 'projectId', 'running', 'sessionId', 'startedAt', 'title']);
  assert.doesNotMatch(JSON.stringify(page), /swordfish|bypass|instructions/i);
  assert.deepEqual(
    (await ask('get-agent-page', [writer.id, 1])).sessions.map(({ sessionId }) => sessionId),
    ['2026-01-01'],
  );
});

test('an agent that is archived, not approved or unknown has no page and no check', async () => {
  const asked = [];
  const { old, draft } = world({
    check: async (request) => {
      asked.push(request);
      return {};
    },
  });
  for (const id of [old.id, draft.id, 'nobody']) {
    assert.deepEqual(await ask('get-agent-page', [id]), GONE, id);
    assert.deepEqual(await ask('check-agent-start', [{ profileId: id, projectId: null, projectPath: '/p' }]), GONE, id);
  }
  assert.deepEqual(asked, []);
});

test('the check is asked with what the device chose, and the words of its problems name no account and no folder', async () => {
  const asked = [];
  const codes = ['account-gone', 'chosen-account-gone', 'project-account-gone', 'login-not-seen', 'quota-full', 'cli-missing'];
  const { writer } = world({
    check: async (request) => {
      asked.push(request);
      return {
        ok: false,
        cli: 'claude',
        account: 'jane@example.com',
        billing: 'usage',
        problems: codes.map((code) => ({ level: 'stop', code, text: `${code}: the Claude folder /home/demo/.claude-work of jane@example.com` })),
        notes: ['A note.'],
      };
    },
  });
  const answer = await ask('check-agent-start', [{ profileId: writer.id, projectId: 'p1', projectPath: '/p', cli: null, readOnly: false }]);
  assert.deepEqual(Object.keys(answer).sort(), ['account', 'billing', 'cli', 'notes', 'ok', 'problems']);
  assert.deepEqual(
    answer.problems.map(({ code }) => code),
    codes,
  );
  for (const problem of answer.problems.slice(0, -1)) assert.doesNotMatch(problem.text, /jane|claude-work/, problem.code);
  assert.match(answer.problems.at(-1).text, /^cli-missing/, 'what names no account goes as it is');
  await ask('check-agent-start', [{ profileId: writer.id, projectId: null, projectPath: '/p', cli: 'codex', readOnly: true }]);
  assert.deepEqual(asked, [
    { profileId: writer.id, projectId: 'p1', projectPath: '/p' },
    { profileId: writer.id, projectId: null, projectPath: '/p', cli: 'codex', readOnly: true },
  ]);
});

test('a check that fails answers with words of its own, not with a broken call or a folder of the computer', async (t) => {
  const logged = t.mock.method(console, 'error', () => {});
  const { writer } = world({
    check: async () => {
      throw new Error("ENOENT: no such file or directory, open '/work/shop/local.sh'");
    },
  });
  assert.deepEqual(await ask('check-agent-start', [{ profileId: writer.id, projectId: null, projectPath: '/p' }]), { error: 'The computer could not check this start.' });
  assert.equal(logged.mock.callCount(), 1);
});

test('what a device asks is checked before anything is looked at', async () => {
  const { writer } = world();
  for (const [method, params] of [
    ['get-agent-page', [42]],
    ['get-agent-page', [writer.id, -1]],
    ['check-agent-start', [{ profileId: writer.id, projectPath: '/p' }]],
    ['check-agent-start', [{ profileId: writer.id, projectId: 7, projectPath: '/p' }]],
    ['check-agent-start', [{ profileId: writer.id, projectId: null, projectPath: '/p', cli: 'bash' }]],
    ['check-agent-start', [{ profileId: writer.id, projectId: null, projectPath: '/p', account: 'a' }]],
    ['get-agent-defaults', []],
  ]) {
    assert.match((await api.call(method, params, null)).error, /Wrong parameter/, `${method} ${JSON.stringify(params)}`);
  }
});

test('the default agents of a project are given only while they can be used', async () => {
  const { agents, writer } = world();
  const second = agents.create({ name: 'Second' });
  agents.setDefault('project', 'p1', writer.id);
  agents.setDefault('track', 't1', second.id);
  const saved = { project: { id: writer.id, name: 'Test writer' }, tracks: { t1: { id: second.id, name: 'Second' } } };
  assert.deepEqual(await ask('get-agent-defaults', ['p1']), { project: writer.id, tracks: { t1: second.id }, saved });
  agents.setStatus(writer.id, 'archived');
  agents.store.save({ ...agents.store.get(second.id), approved: false });
  assert.deepEqual(await ask('get-agent-defaults', ['p1']), { project: null, tracks: {}, saved });
  assert.deepEqual(await ask('get-agent-defaults', ['none']), { project: null, tracks: {}, saved: { project: null, tracks: {} } });
});

test('a phone hears that the agents changed, and may read them without being able to change them', () => {
  assert.equal(api.forwardsEvent('agent-profiles-changed'), true);
  const methods = api.capabilities();
  for (const method of ['get-agents', 'get-agent-page', 'check-agent-start', 'get-agent-defaults']) assert.ok(JSON.stringify(methods).includes(`"${method}"`), method);
  assert.doesNotMatch(JSON.stringify(methods), /create-agent|update-agent|approve-agent|delete-agent|save-agent/);
});

test('an account the device chose goes to the check, and a folder that is none is refused', async () => {
  const asked = [];
  const { writer } = world({
    check: async (request) => {
      asked.push(request);
      return { ok: true, cli: 'claude', account: 'Work', billing: 'subscription', problems: [], notes: [] };
    },
  });
  const request = { profileId: writer.id, projectId: null, projectPath: '/p' };
  assert.equal((await ask('check-agent-start', [{ ...request, claudeConfigDir: '/home/demo/.claude-work' }])).account, 'Work');
  await ask('check-agent-start', [{ ...request, claudeConfigDir: null }]);
  assert.deepEqual(asked, [{ ...request, claudeConfigDir: '/home/demo/.claude-work' }, request]);
  assert.match((await api.call('check-agent-start', [{ ...request, claudeConfigDir: '' }], null)).error, /Wrong parameter/);
});

test('with no project and no folder, how an agent is paid is asked of one that cannot start yet too', async () => {
  const { old, draft } = world();
  const nowhere = { projectId: null, projectPath: '' };
  for (const id of [old.id, draft.id]) {
    assert.equal((await ask('check-agent-start', [{ profileId: id, ...nowhere }])).billing, 'subscription', id);
    assert.deepEqual(await ask('check-agent-start', [{ profileId: id, ...nowhere, projectId: 'p1' }]), GONE, id);
  }
  assert.deepEqual(await ask('check-agent-start', [{ profileId: 'nobody', ...nowhere }]), GONE);
});

test('a saved default that was deleted is not named', async () => {
  const { agents, writer } = world();
  agents.setDefault('project', 'p1', writer.id);
  agents.setDefault('track', 't1', writer.id);
  const { defaults } = agents.store;
  const kept = defaults.of.bind(defaults);
  // As a database that still names an agent that is gone.
  defaults.of = (projectId) => ({ ...kept(projectId), project: 'gone', tracks: { t1: 'gone' } });
  assert.deepEqual(await ask('get-agent-defaults', ['p1']), { project: null, tracks: {}, saved: { project: null, tracks: {} } });
});
