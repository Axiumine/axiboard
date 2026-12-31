// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What an agent adds to the start of a Codex or an OpenCode session: Codex's arguments (harnesses/codex-launch.ts), and
// for OpenCode the entry of its instructions and the permissions of a read-only one (opencode-tools.ts,
// opencode-launch-prepare.ts, opencode-sessions.ts). The service is a fake that records each request.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const paths = require('../testing/paths');
const { APP, makeTools, launch, meanwhile } = require('./helpers/opencode-tools-app');
const { fakeService } = require('./helpers/opencode-sessions-rig');

const codex = require(paths.file('harnesses/codex'));
const { createOpencodeSessions } = require(paths.file('opencode-sessions'));
const { prepareOpencodeLaunch } = require(paths.file('opencode-launch'));
const { AGENT_NOT_STARTED, NOT_STARTED } = require(paths.file('opencode-tools'));

const codexArgs = (options) => codex.buildLaunchArgs({ sessionId: 'id-1', isNew: false, options });
const after = (args, flag) => args.flatMap((arg, at) => (arg === flag ? [args[at + 1]] : []));

test('Codex gets the instructions as one TOML string, and a value that is not text is left out', () => {
  const text = 'Line one\n"two" \\ three';
  const args = codexArgs({ agentInstructions: text });
  assert.ok(after(args, '-c').includes(`developer_instructions=${JSON.stringify(text)}`));
  assert.ok(!codexArgs({ agentInstructions: ['x'] }).some((arg) => arg.startsWith('developer_instructions')));
});

test('a new session and a fork carry the instructions and the sandbox as a resume does', () => {
  const options = { agentInstructions: 'Be brief.', agentStart: { readOnly: true } };
  for (const launchOf of [
    { isNew: true, options },
    { isNew: true, options: { ...options, forkFrom: 'id-0' } },
  ]) {
    const args = codex.buildLaunchArgs({ sessionId: 'id-1', ...launchOf });
    assert.ok(after(args, '-c').includes('developer_instructions="Be brief."'));
    assert.deepEqual(after(args, '--sandbox'), ['read-only']);
  }
});

test('a read-only agent gets the read-only sandbox, whatever the folder says, and no added folder', () => {
  const options = { codexSandbox: 'danger-full-access', dangerouslySkipPermissions: true, addDirs: '/work/other', agentStart: { readOnly: true } };
  const args = codexArgs(options);
  assert.deepEqual(after(args, '--sandbox'), ['read-only']);
  assert.ok(!args.includes('--dangerously-bypass-approvals-and-sandbox'));
  assert.ok(!args.includes('--add-dir'));
  assert.deepEqual(after(codexArgs({ ...options, agentStart: { readOnly: false } }), '--sandbox'), []);
});

test('the permissions of a read-only OpenCode session deny edits and the shell, and only an OpenCode id is patched', async () => {
  const service = fakeService(() => ({ status: 204, body: null }));
  const sessions = createOpencodeSessions({ service });
  assert.deepEqual(await sessions.restrict('ses_a'), { ok: true });
  assert.deepEqual(service.requests, [{ method: 'PATCH', path: '/api/session/ses_a', body: { permissions: ['edit', 'shell'].map((action) => ({ action, resource: '*', effect: 'deny' })) } }]);
  assert.equal((await sessions.restrict('../ses_a')).ok, false);
  assert.equal(service.requests.length, 1);
  const refused = createOpencodeSessions({ service: fakeService(() => ({ status: 500, body: null })) });
  assert.deepEqual(await refused.restrict('ses_a'), { ok: false, error: 'the service answered 500 to the permissions' });
});

/** The preparation over a link that records what the session is given; `fail` names the step that answers an error. */
async function prepare({ agent, isNew = true, fail = '' }) {
  const steps = [];
  const step =
    (name) =>
    async (...args) => {
      steps.push([name, ...args]);
      return fail === name ? { ok: false, error: `${name} failed` } : { ok: true };
    };
  let ready = false;
  const result = await prepareOpencodeLaunch(
    { launchFolder: '/box/launch', openCodeId: 'ses_a', directory: APP, isNew, tools: false, deadlineMs: 2500, agent },
    {
      fs: { readFileSync: () => '/box/state\nrecent', writeFileSync: () => (ready = true) },
      timers: { now: () => 0, setTimeout, clearTimeout },
      realpath: (folder) => folder,
      connect: () => ({ service: { discover: async () => ({ ok: true }) }, sessions: { create: step('create'), setInstructions: step('tools'), setAgent: step('agent'), restrict: step('restrict') } }),
    },
  );
  return { result, ready, names: steps.map((one) => one[0]), steps };
}

test('a new session of an agent is created before its text and its permissions, then released', async () => {
  const made = await prepare({ agent: { text: 'Be brief.', readOnly: true } });
  assert.deepEqual([made.result, made.ready], [{ ok: true }, true]);
  assert.deepEqual(made.names, ['create', 'agent', 'restrict']);
  assert.deepEqual(made.steps[1], ['agent', 'ses_a', APP, 'Be brief.']);
  assert.deepEqual((await prepare({ isNew: false, agent: { text: null, readOnly: false } })).names, ['agent']);
});

test('a text or a permission that is refused does not release the session', async () => {
  for (const fail of ['agent', 'restrict']) {
    const made = await prepare({ agent: { text: 'Be brief.', readOnly: true }, fail });
    assert.deepEqual([made.result, made.ready], [{ ok: false, error: `${fail} failed` }, false]);
  }
});

const OFF = { settings: { [APP]: false } };
const agentOptions = (more = {}) => ({ agentStart: { readOnly: false }, agentInstructions: 'Be brief.', ...more });

test('an OpenCode session of an agent must start through the script, also with the tools off', (t) => {
  const made = makeTools(t, OFF);
  const plan = made.tools.plan({ launchId: 'ses_a', projectPath: APP, isNew: true, options: agentOptions(), shell: '/bin/zsh' });
  assert.deepEqual([plan.mode, plan.agent], ['required', { text: 'Be brief.', readOnly: false }]);
  assert.ok(plan.script);
  const none = made.tools.plan({ launchId: 'ses_a', projectPath: APP, isNew: true, options: { agentStart: { readOnly: false } }, shell: '/bin/zsh' });
  assert.deepEqual([none.mode, none.agent], ['optional', { text: null, readOnly: false }]);
});

test('a resumed session whose agent is gone has its text taken away, and stays read-only if it was', (t) => {
  const made = makeTools(t, OFF);
  const of = (options, isNew = false) => made.tools.plan({ launchId: 'ses_a', projectPath: APP, isNew, options, shell: '/bin/zsh' });
  assert.deepEqual([of({ agentReadOnly: true }).mode, of({ agentReadOnly: true }).agent], ['required', { text: null, readOnly: true }]);
  assert.equal(of({}).agent, undefined, 'it never had one');
});

test('a shell that cannot run the script starts the session as it is, with nothing of the agent', (t) => {
  const made = makeTools(t, OFF);
  const plan = made.tools.plan({ launchId: 'ses_a', projectPath: APP, isNew: true, options: agentOptions({ agentStart: { readOnly: true } }), shell: '/usr/bin/fish' });
  assert.deepEqual([plan.script, plan.agent, plan.mode], [null, undefined, 'optional']);
});

test('when the script cannot be written, a session of an agent does not start, and says that it is the agent', (t) => {
  const made = makeTools(t, OFF);
  fs.writeFileSync(`${made.dataDir}/opencode-launch`, 'a file where the folder goes');
  const of = (options) => made.tools.plan({ launchId: 'ses_a', projectPath: APP, isNew: true, options, shell: '/bin/zsh' });
  assert.deepEqual(of(agentOptions()), { error: AGENT_NOT_STARTED });
  assert.deepEqual(of({ opencodeModel: 'p/m' }), { error: NOT_STARTED });
});

test("the launch writes the agent's own entry and its permissions on the service, and waits for them", async (t) => {
  const made = makeTools(t, OFF);
  const { waited } = launch(made, { options: agentOptions({ agentStart: { readOnly: true } }) });
  const [{ input, deps }] = made.prepared;
  assert.deepEqual(input.agent, { text: 'Be brief.', readOnly: true });
  const link = deps.connect('/box/state');
  assert.deepEqual(await meanwhile(made, link.sessions.setAgent('ses_new', APP, 'Be brief.')), { ok: true });
  assert.deepEqual(await meanwhile(made, link.sessions.restrict('ses_new')), { ok: true });
  assert.deepEqual(made.record.slice(-2), [
    ['PUT', '/api/experimental/session/ses_new/instructions/entries/axiboard-agent', APP, 'Be brief.'],
    ['PATCH', '/api/session/ses_new', undefined, null],
  ]);
  made.prepared[0].finish({ ok: false, error: 'the service answered 500' });
  assert.deepEqual(await waited, { ok: false, error: AGENT_NOT_STARTED });
});
