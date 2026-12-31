// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session of an agent started from the phone, Axiboard Server or a task (src/main/remote-launch.ts): what only the
// computer may say is taken out, what the user chose in the form is told apart, and the agent's CLI is the usual one.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const sessionConfig = require(paths.file('public/session-config'));
const { createSessionLauncher } = require(paths.file('remote-launch'));
const { onScheduleAgent } = require(paths.file('src/main/schedules/agent.ts'));

/** The folder asks for acceptEdits and opus. */
function setup(t) {
  onScheduleAgent((id) => ({ cx: { cli: 'codex' }, cl: { cli: 'claude' } })[id] ?? null);
  t.after(() => onScheduleAgent(() => null));
  const opened = [];
  const launcher = createSessionLauncher({
    openTerminal: async (...args) => {
      opened.push(args[3]);
      return { ok: true };
    },
    effectiveSettings: () => ({ permissionMode: 'acceptEdits', model: 'opus' }),
    sessionConfig,
    // A row from before rows kept their CLI.
    getCachedSession: (id) => (id === 'kept' ? { sessionId: id, projectPath: '/p/app' } : null),
    activeSessions: new Map(),
    onLaunched: () => {},
  });
  const run = async (spec, trusted = { origin: 'phone' }) => {
    await launcher.launch({ mode: 'new', projectPath: '/p/app', ...spec }, trusted);
    return opened.at(-1);
  };
  return run;
}

test('a client cannot say what only main puts in an agent’s session', async (t) => {
  const run = setup(t);
  const options = await run({ options: { agentStart: { file: '/x' }, agentClaudeConfigDir: 'acc', agentShown: ['permissionMode'], agentProfileId: 'cl' } }, null);
  for (const key of ['agentStart', 'agentClaudeConfigDir', 'agentShown']) assert.equal(key in options, false, key);
});

test('an agent’s session runs on the agent’s CLI when the client names none, over the folder’s options', async (t) => {
  const run = setup(t);
  const codex = await run({ options: { agentProfileId: 'cx' } });
  assert.equal(codex.runtime, 'codex');
  assert.equal((await run({ options: { agentProfileId: 'cx' }, runtime: 'claude' })).runtime, 'claude');
  assert.equal((await run({ options: { agentProfileId: 'gone' } })).runtime, 'claude');
  const claude = await run({ options: { agentProfileId: 'cl', model: 'haiku' } });
  assert.deepEqual([claude.permissionMode, claude.model], ['acceptEdits', 'haiku']);
  assert.equal((await run({ options: { agentProfileId: '' } })).runtime, 'claude');
});

test('what differs from the folder in a form is the user’s choice, and what the form showed is listed', async (t) => {
  const run = setup(t);
  const options = await run({ options: { agentProfileId: 'cl', permissionMode: 'acceptEdits', model: 'haiku', effort: '', dangerouslySkipPermissions: false, agentOverrides: { effort: 'high' } } });
  assert.deepEqual(options.agentOverrides, { model: 'haiku', effort: 'high' });
  assert.deepEqual(options.agentShown.sort(), ['dangerouslySkipPermissions', 'effort', 'model', 'permissionMode']);
  const same = await run({ options: { agentProfileId: 'cl', permissionMode: 'acceptEdits', model: 'opus' } }, { origin: 'terminal' });
  assert.equal(same.agentOverrides, undefined);
  assert.deepEqual(same.agentShown.sort(), ['model', 'permissionMode']);
});

test('only a client’s form is read so: not a task’s choices, not the app’s own starts, not a terminal', async (t) => {
  const run = setup(t);
  const spec = { options: { agentProfileId: 'cl', model: 'haiku' } };
  assert.equal((await run(spec, null)).agentShown, undefined);
  assert.equal((await run(spec, { origin: 'voice' })).agentShown, undefined);
  assert.equal((await run({ ...spec, scheduleId: 'job' })).agentShown, undefined);
  assert.equal((await run({})).agentShown, undefined, 'no options: no form');
  assert.equal((await run({ options: { type: 'terminal' } })).agentShown, undefined);
  assert.deepEqual(await run({ ...spec, runtime: 'terminal' }), { type: 'terminal' });
});

test('a resume from a form of a session with no CLI saved is read as Claude’s', async (t) => {
  const run = setup(t);
  const options = await run({ mode: 'resume', sessionId: 'kept', options: { model: 'haiku' } });
  assert.deepEqual([options.agentOverrides, options.agentShown], [{ model: 'haiku' }, ['model']]);
});
