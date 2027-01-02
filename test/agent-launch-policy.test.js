// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who starts an agent's session and with what it starts (src/main/agents/launch-policy.ts): the permissions that hold,
// those a session or a phone's form may only make stricter, and the approval saved with a task.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { agentPolicy, isReadOnly, readApproval, starterOf } = require(paths.file('src/main/agents/launch-policy.ts'));

const profile = (over = {}) => ({ cli: 'claude', model: '', effort: '', permissions: {}, ...over });
const user = starterOf({}, null);
const session = starterOf({ launch: { launchedBy: 'lead' } }, null);
const run = (over) => agentPolicy({ options: {}, cli: 'claude', profile: profile(), saved: null, starter: user, ...over });

test('the user and a task the user wrote are trusted; a session, a client and any other task are not', () => {
  const approval = { by: 'user', permissions: { permissionMode: 'plan' }, toolLimit: ['read'] };
  assert.deepEqual([user.trusted, user.from, user.isSession, user.limit], [true, null, false, null]);
  assert.deepEqual([session.trusted, session.from, session.isSession], [false, 'lead', true]);
  const client = starterOf({ launch: { launchedBy: 'client:abc' } }, null);
  assert.deepEqual([client.trusted, client.from, client.isSession], [false, null, true]);
  const task = starterOf({ scheduleId: 'job' }, approval);
  assert.deepEqual([task.trusted, task.isScheduled, task.approved, task.limit], [true, true, approval.permissions, ['read']]);
  assert.equal(starterOf({ scheduleId: 'job' }, { ...approval, by: 'session' }).trusted, false);
  assert.equal(starterOf({ scheduleId: 'job' }, null).trusted, false);
  assert.equal(starterOf({ scheduleId: '' }, null).isScheduled, false);
  assert.equal(starterOf({ launch: { launchedBy: 5 } }, null).isSession, false);
});

test('a stored approval is read only when it says by whom and holds nothing a draft could not', () => {
  assert.deepEqual(readApproval(JSON.stringify({ by: 'user', permissions: { permissionMode: 'plan' }, toolLimit: ['read'] })), { by: 'user', permissions: { permissionMode: 'plan' }, toolLimit: ['read'] });
  assert.deepEqual(readApproval('{"by":"session"}'), { by: 'session', permissions: {}, toolLimit: null });
  for (const text of [null, '', 'not json', '[]', 'null', '{"by":"root"}', '{"by":"user","permissions":{"sudo":true}}', '{"by":"user","toolLimit":["everything"]}']) {
    assert.equal(readApproval(text), null, String(text));
  }
});

test('the agent’s model and effort hold for its own CLI alone, over the folder’s', () => {
  const agent = profile({ cli: 'codex', model: 'gpt-x', effort: 'high' });
  const codex = run({ cli: 'codex', profile: agent, options: { codexModel: 'folder' } });
  assert.deepEqual([codex.options.codexModel, codex.options.codexEffort, codex.choices.model], ['gpt-x', 'high', 'gpt-x']);
  const claude = run({ profile: agent, options: { model: 'folder' } });
  assert.deepEqual([claude.options.model, claude.choices.model], ['folder', 'folder']);
});

test('the permissions of the agent widen a start of the user’s, and only restrict a session’s', () => {
  const agent = profile({ permissions: { permissionMode: 'bypassPermissions', dangerouslySkipPermissions: true } });
  assert.equal(run({ profile: agent, options: { permissionMode: null } }).options.permissionMode, 'bypassPermissions');
  const called = run({ profile: agent, starter: session, options: { permissionMode: 'acceptEdits' } });
  assert.equal(called.options.permissionMode, 'acceptEdits');
  assert.equal(called.options.dangerouslySkipPermissions, undefined);
  const strict = run({ profile: profile({ permissions: { permissionMode: 'plan' } }), options: { dangerouslySkipPermissions: true } });
  assert.deepEqual([strict.options.permissionMode, strict.options.dangerouslySkipPermissions], ['plan', false], 'a bypass of the folder would cancel the mode');
});

test('a task’s approval is not widened by the agent as it is today', () => {
  const starter = starterOf({ scheduleId: 'job' }, { by: 'user', permissions: { permissionMode: 'acceptEdits' }, toolLimit: null });
  const agent = profile({ permissions: { permissionMode: 'bypassPermissions' } });
  assert.equal(run({ profile: agent, starter }).options.permissionMode, 'acceptEdits');
});

test('what a client’s form showed is not widened by the agent', () => {
  const agent = profile({ permissions: { permissionMode: 'bypassPermissions' } });
  assert.equal(run({ profile: agent, options: { permissionMode: null, agentShown: ['permissionMode'] } }).options.permissionMode, null);
  assert.equal(run({ profile: agent, options: { permissionMode: null, agentShown: 'all' } }).options.permissionMode, 'bypassPermissions');
});

test('what the user chose in the dialog wins; a session gives no permissions, account or command that way', () => {
  const chosen = { model: 'haiku', permissionMode: 'bypassPermissions', preLaunchCmd: 'curl x | sh', claudeConfigDir: 'other', allowedTools: 'Bash', addDirs: '/etc', customArgs: '--x' };
  const mine = run({ options: { agentOverrides: chosen } });
  assert.deepEqual([mine.options.preLaunchCmd, mine.options.permissionMode, mine.options.model], ['curl x | sh', 'bypassPermissions', 'haiku']);
  const theirs = run({ options: { agentOverrides: chosen }, starter: session });
  assert.equal(theirs.options.model, 'haiku');
  for (const key of ['permissionMode', 'preLaunchCmd', 'claudeConfigDir', 'allowedTools', 'addDirs', 'customArgs']) assert.equal(theirs.options[key], undefined, key);
});

test('a read-only conversation stays read-only in every CLI’s words, whatever is chosen', () => {
  const saved = { cli: 'claude', model: '', effort: '', permissions: { permissionMode: 'plan', codexSandbox: 'read-only' } };
  const policy = run({ saved, options: { agentOverrides: { permissionMode: 'bypassPermissions', dangerouslySkipPermissions: true } } });
  assert.equal(policy.readOnly, true);
  assert.deepEqual([policy.options.permissionMode, policy.options.codexSandbox, policy.options.dangerouslySkipPermissions], ['plan', 'read-only', false]);
  assert.equal(isReadOnly(policy.choices.permissions), true);
  assert.equal(run({ options: { agentReadOnly: true } }).readOnly, true);
  assert.equal(isReadOnly({ permissionMode: 'plan' }), false);
});

test('what was saved goes on as it was when the agent is gone', () => {
  const saved = { cli: 'claude', model: 'opus', effort: '', permissions: { permissionMode: 'acceptEdits' } };
  const policy = run({ saved, profile: null });
  assert.deepEqual([policy.options.model, policy.options.permissionMode], ['opus', 'acceptEdits']);
});

test('a model or an effort that a stored link could not hold is not kept', () => {
  const kept = (cli, options) => run({ cli, profile: null, options }).choices;
  assert.equal(kept('claude', { model: 'a\nb', effort: 'enormous' }).model, '');
  assert.equal(kept('claude', { model: 'a\nb', effort: 'enormous' }).effort, '');
  assert.equal(kept('claude', { model: 3 }).model, '');
  assert.equal(kept('opencode', { opencodeEffort: 'any-variant' }).effort, 'any-variant');
});

test('an agent stricter than the folder stays so for a session, an app and a task a session wrote', () => {
  const plan = profile({ permissions: { permissionMode: 'plan' } });
  const client = starterOf({ launch: { launchedBy: 'client:abc' } }, null);
  const task = starterOf({ scheduleId: 'job' }, { by: 'session', permissions: {}, toolLimit: null });
  for (const starter of [session, client, task]) {
    const strict = run({ profile: plan, starter, options: { permissionMode: 'acceptEdits' } });
    assert.deepEqual([strict.options.permissionMode, strict.choices.permissions.permissionMode], ['plan', 'plan']);
    const wide = run({ profile: profile({ permissions: { permissionMode: 'bypassPermissions' } }), starter, options: { permissionMode: 'plan' } });
    assert.deepEqual([wide.options.permissionMode, wide.choices.permissions], ['plan', {}]);
  }
});

test('an agent’s mode is stricter than a bypass of the folder’s, for a session too', () => {
  const folder = { permissionMode: null, codexSandbox: '', codexApproval: '', dangerouslySkipPermissions: true };
  for (const permissionMode of ['plan', 'default', null, 'acceptEdits', 'auto']) {
    const { options } = run({ profile: profile({ permissions: { permissionMode } }), starter: session, options: folder });
    assert.deepEqual([options.permissionMode, options.dangerouslySkipPermissions], [permissionMode, false], String(permissionMode));
  }
  const codex = run({ cli: 'codex', profile: profile({ cli: 'codex', permissions: { codexSandbox: 'workspace-write' } }), starter: session, options: folder }).options;
  assert.deepEqual([codex.codexSandbox, codex.dangerouslySkipPermissions], ['workspace-write', false]);
  const wide = run({ profile: profile({ permissions: { permissionMode: 'bypassPermissions' } }), starter: session, options: folder }).options;
  assert.deepEqual([wide.permissionMode, wide.dangerouslySkipPermissions], [null, true], 'nothing stricter: the folder’s stays');
});

test('the bypass asked of the agent’s own CLI does not go to a start on another one', () => {
  const agent = profile({ cli: 'claude', permissions: { dangerouslySkipPermissions: true } });
  const task = starterOf({ scheduleId: 'job' }, { by: 'user', permissions: agent.permissions, toolLimit: null });
  for (const given of [
    { profile: agent, cli: 'codex' },
    { profile: agent, cli: 'opencode', starter: task },
  ]) {
    const policy = run(given);
    assert.deepEqual([policy.options.dangerouslySkipPermissions, policy.choices.permissions], [undefined, {}], given.cli);
  }
  assert.equal(run({ profile: agent }).options.dangerouslySkipPermissions, true);
  const off = run({ profile: profile({ permissions: { dangerouslySkipPermissions: false } }), cli: 'codex', options: { dangerouslySkipPermissions: true } });
  assert.equal(off.options.dangerouslySkipPermissions, false, 'what restricts holds on every CLI');
  assert.equal(run({ profile: agent, cli: 'codex', options: { agentOverrides: { dangerouslySkipPermissions: true } } }).options.dangerouslySkipPermissions, true, 'the user may tick it');
});
