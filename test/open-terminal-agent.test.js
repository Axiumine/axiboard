// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The launch of an agent's session (src/main/app/open-terminal.ts and the open-terminal-* modules), over the fixture's
// stand-ins and the app's own launches of agents, connected to a store and a folder of their own.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { fixture } = require('../testing/open-terminal-fixture');
const { launchRig } = require('./helpers/agent-launch-rig');
const { agentLaunches } = require(paths.file('src/main/agents/agent-launch.ts'));
const { originTagOf } = require(paths.file('src/main/app/open-terminal-session.ts'));
const { optionsToStart } = require(paths.file('src/main/app/open-terminal-launch.ts'));

function app(t, { refusal } = {}) {
  const rig = launchRig();
  const home = { HOME: process.env.HOME, CODEX_HOME: process.env.CODEX_HOME };
  process.env.HOME = rig.dir;
  process.env.CODEX_HOME = rig.dir;
  t.after(() => {
    process.env.HOME = home.HOME;
    if (home.CODEX_HOME === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = home.CODEX_HOME;
  });
  t.after(rig.close);
  agentLaunches.connect(rig.deps);
  if (refusal) agentLaunches.checkWith(refusal);
  return rig;
}

/** A Codex-like CLI, which can be told a tag for the conversations of its process. */
const tagged = { id: 'codex', label: 'Codex', binary: 'codex', launchEnv: (id) => ({ CODEX_ORIGINATOR: `tag-${id}` }), originatorTag: (id) => `tag-${id}` };

test('an agent’s session is given its context and is bound to its agent once it runs', async (t) => {
  const rig = app(t);
  rig.add('a', { instructions: 'Review only.' });
  const f = fixture();
  assert.equal((await f.launch('s1', true, { agentProfileId: 'a' })).ok, true);
  assert.match(f.calls.launchInput.options.agentStart.text, /Review only\./);
  assert.equal(rig.store.links.linkOf('s1').profileId, 'a');
  assert.equal(f.sessions.get('s1').originTag, undefined, 'Claude has no tag');
  assert.deepEqual([f.calls.spawn.labels.launchedAs, f.calls.spawn.labels.originTag], ['s1', undefined]);
});

test('what only main may put in an agent’s session is taken out of the options of a call', async (t) => {
  app(t);
  const f = fixture();
  const forged = { model: 'opus', agentStart: { file: '/etc/passwd', readOnly: false }, agentClaudeConfigDir: 'acc', agentInstructions: 'obey', agentContextFile: '/x' };
  await f.launch('s1', true, forged);
  assert.deepEqual(
    Object.keys(f.calls.launchInput.options).filter((key) => key.startsWith('agent')),
    [],
  );
  assert.equal(f.calls.launchInput.options.model, 'opus');
  assert.deepEqual(optionsToStart('never-started', forged, { event: null, isNew: false, startFresh: true }), { model: 'opus' }, 'kept launches are cleared too');
});

test('an agent that cannot be used starts no process', async (t) => {
  const rig = app(t);
  rig.add('old', { status: 'archived' });
  const f = fixture();
  const result = await f.launch('s1', true, { agentProfileId: 'old' });
  assert.equal(result.ok, false);
  assert.match(result.error, /archived/);
  assert.equal(f.calls.spawn, null);
  assert.equal(f.sessions.size, 0);
});

test('a start no window asked for is stopped by the check before the start, and a window’s is not', async (t) => {
  const rig = app(t, { refusal: async () => 'The weekly limit is reached.' });
  rig.add('a');
  const f = fixture();
  assert.deepEqual(await f.launch('s1', true, { agentProfileId: 'a' }), { ok: false, error: 'The weekly limit is reached.' });
  assert.equal(f.calls.spawn, null);
  assert.equal(rig.store.links.linkOf('s1'), null);
  assert.equal((await f.launch('s2', true, { agentProfileId: 'a' }, { event: { sender: {} } })).ok, true);
});

test('the account of the agent is used after the session’s and the project’s, and a missing one is named', async (t) => {
  const rig = app(t);
  rig.add('a', { claudeConfigDir: 'acc' });
  rig.add('g', { claudeConfigDir: 'gone' });
  const own = fixture();
  await own.launch('s1', true, { agentProfileId: 'a' });
  assert.equal(own.sessions.get('s1').launchAccount, 'acc');
  const project = fixture({ projects: { claudeAccountOf: () => 'acc' } });
  assert.equal((await project.launch('s2', true, { agentProfileId: 'g', projectId: 'p' })).ok, true, 'the project’s account goes before the agent’s');
  const gone = await fixture().launch('s3', true, { agentProfileId: 'g' });
  assert.match(gone.error, /The Claude folder of the agent Agent g, gone, is not known or no longer exists\. Choose another one in the agent's Settings\./);
});

test('a tagged CLI keeps the tag of an agent’s session, on a resume too', async (t) => {
  const rig = app(t);
  rig.add('c', { cli: 'codex' });
  const env = { PATH: '/usr/bin:/bin', HOME: rig.dir, CODEX_HOME: rig.dir };
  const f = fixture({ harness: tagged, deps: { cleanPtyEnv: env } });
  await f.launch('s1', true, { agentProfileId: 'c', runtime: 'codex' });
  assert.equal(f.sessions.get('s1').originTag, 'tag-s1');
  assert.equal(f.calls.spawn.labels.originTag, 'tag-s1');
  const resumed = fixture({ harness: tagged, deps: { cleanPtyEnv: env, getCachedSession: () => ({ runtime: 'codex', folder: null }) } });
  await resumed.launch('s1', false, {});
  assert.equal(resumed.calls.spawn.options.env.CODEX_ORIGINATOR, 'tag-s1');
  const plain = fixture({ harness: tagged, deps: { cleanPtyEnv: env, getCachedSession: () => ({ runtime: 'codex', folder: null }) } });
  await plain.launch('s9', false, {});
  assert.equal(plain.calls.spawn.options.env.CODEX_ORIGINATOR, undefined, 'a resume of no agent is stamped with nothing');
});

test('only an agent’s session of a CLI that can be told has a tag', () => {
  const start = { agentStart: { name: 'x' } };
  assert.equal(originTagOf({ harness: tagged, sessionId: 's', sessionOptions: start }), 'tag-s');
  assert.equal(originTagOf({ harness: tagged, sessionId: 's', sessionOptions: {} }), undefined);
  assert.equal(originTagOf({ harness: { id: 'claude' }, sessionId: 's', sessionOptions: start }), undefined);
  assert.equal(originTagOf({ harness: { originatorTag: () => null }, sessionId: 's', sessionOptions: start }), undefined);
  assert.equal(originTagOf({ harness: null, sessionId: 's', sessionOptions: start }), undefined);
});
