// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The change of id of an agent's session (src/main/app/pending-launch.ts): a pending launch takes the agent with it to
// its real id, and a conversation the process begins later (Codex's /new) is of the same agent.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { launchRig } = require('./helpers/agent-launch-rig');
const { agentLaunches } = require(paths.file('src/main/agents/agent-launch.ts'));
const { createPendingLaunch } = require(paths.file('src/main/app/pending-launch.ts'));

/** `signals` by the path of each rollout. */
function app(t, sessions, signals = {}, { harnessId = 'codex' } = {}) {
  const rig = launchRig();
  t.after(rig.close);
  agentLaunches.connect(rig.deps);
  rig.add('a');
  const claimed = new Set();
  const activeSessions = new Map(Object.entries(sessions));
  const state = {
    activeSessions,
    getHarness: () => ({ id: harnessId, matchesLaunch: (s, launch) => s?.originator === launch.tag, readLaunchSignals: (file) => signals[file] ?? null }),
    DEFAULT_HARNESS: 'claude',
    log: { info() {}, error() {} },
    emit() {},
    dbModule: { rekeyScheduleSession() {}, rekeySessionLaunch() {} },
    claimSessionId: (id) => claimed.add(id),
    isSessionIdClaimed: (id) => claimed.has(id),
    rekeyMcpServer() {},
    moveSessionAssignment() {},
    rekeyPlanLinks() {},
  };
  const link = (id) => {
    agentLaunches.started(id, { sessionId: id, profileId: 'a', profileName: 'Agent a', revision: 1, how: 'started', fromSessionId: null, projectId: null, choices: null, toolLimit: ['read'], startedAt: '2026-05-04' });
  };
  return { ...createPendingLaunch(() => state), rig, claimed, activeSessions, link };
}

const rollout = (id) => `/rollouts/2026/rollout-${id}.jsonl`;
const begun = (id, over = {}) => ({ sessionId: id, originator: 'tag-1', ...over });
const followed = (over = {}) => ({ runtime: 'codex', originTag: 'tag-1', ...over });

test('a launch that finds its id takes the agent with it', (t) => {
  const file = rollout('real');
  const a = app(t, { temp: { runtime: 'codex', pendingLaunch: { tag: 'tag-1', spawnedAt: 0 } } }, { [file]: begun('real') });
  a.link('temp');
  a.resolvePendingLaunches([file]);
  assert.equal(a.rig.store.links.linkOf('temp'), null);
  assert.equal(a.rig.store.links.linkOf('real').profileId, 'a');
});

test('a new conversation of an agent’s process is of the same agent with the same limits, once', (t) => {
  const file = rollout('next');
  const a = app(t, { s1: followed() }, { [file]: begun('next') });
  a.link('s1');
  assert.equal(a.hasPendingLaunches(), true, 'it is still watched for');
  a.resolvePendingLaunches([file]);
  a.resolvePendingLaunches([file]);
  assert.deepEqual([a.rig.store.links.linkOf('next').profileId, a.rig.store.links.linkOf('next').toolLimit], ['a', ['read']]);
  assert.equal(a.rig.store.links.linkOf('s1').profileId, 'a', 'the old one keeps it');
  assert.equal(a.activeSessions.get('s1').realSessionId, undefined, 'the tab keeps its id');
  assert.deepEqual([...a.claimed], ['next']);
});

test('the conversation the session has, a subagent’s, another tag’s and one owned already are left alone', (t) => {
  const files = { [rollout('now')]: begun('now'), [rollout('sub')]: begun('sub', { isSubagent: true }), [rollout('other')]: begun('other', { originator: 'tag-2' }), [rollout('open')]: begun('open'), '/notes/next.jsonl': begun('next'), [rollout('nothing')]: null };
  const a = app(t, { s1: followed({ realSessionId: 'now' }), open: { runtime: 'codex' } }, files);
  a.link('now');
  a.resolvePendingLaunches(Object.keys(files));
  assert.deepEqual([...a.claimed], []);
});

test('a fork that a launch of the app still waits for is left to that launch', (t) => {
  const file = rollout('fork');
  const sessions = { s1: followed(), waiting: { runtime: 'codex', pendingLaunch: { forkFrom: 'src', tag: 'tag-9', spawnedAt: 0 } } };
  const a = app(t, sessions, { [file]: begun('fork', { forkedFrom: 'src' }) });
  a.link('s1');
  a.resolvePendingLaunches([file]);
  assert.equal(a.rig.store.links.linkOf('fork'), null);
  a.activeSessions.delete('waiting');
  a.resolvePendingLaunches([file]);
  assert.equal(a.rig.store.links.linkOf('fork').profileId, 'a', 'a fork made inside the CLI follows');
});

test('a session that has ended, is still pending or has no tag is not followed, nor another CLI’s', (t) => {
  const file = rollout('next');
  for (const session of [followed({ exited: true }), followed({ originTag: undefined }), followed({ pendingLaunch: { tag: 'zzz', spawnedAt: 0 }, realSessionId: 'x' })]) {
    const a = app(t, { s1: session }, { [file]: begun('next') });
    a.link('s1');
    a.resolvePendingLaunches([file]);
    assert.equal(a.rig.store.links.linkOf('next'), null);
    assert.equal(a.hasPendingLaunches(), false);
  }
  const other = app(t, { s1: followed() }, { [file]: begun('next') });
  other.link('s1');
  other.resolvePendingLaunches([file], 'opencode');
  assert.equal(other.rig.store.links.linkOf('next'), null);
});
