// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a new session of an agent starts with (src/main/agents/agent-launch.ts): its context in a private file, its
// choices, its account, its link, and the starts that must not happen.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { launchRig, NOW } = require('./helpers/agent-launch-rig');
const paths = require('../testing/paths');
const { createAgentLaunches } = require(paths.file('src/main/agents/agent-launch.ts'));

const rigFor = (t, options) => {
  const rig = launchRig(options);
  t.after(rig.close);
  return rig;
};

test('a new session is told its agent through a private file, and is bound to it once it has started', (t) => {
  const rig = rigFor(t);
  rig.add('a', { instructions: 'Review only.', model: 'opus', effort: 'high' });
  const { sessionOptions, agentLink, agentBySession } = rig.start({ agentProfileId: 'a', projectId: 'p1' });
  const { agentStart } = sessionOptions;
  assert.match(agentStart.text, /## Instructions\n\nReview only\./);
  assert.equal(fs.readFileSync(agentStart.file, 'utf8'), agentStart.text);
  assert.equal(agentStart.file, path.join(rig.dir, 'context', 's1.md'));
  if (process.platform !== 'win32') assert.equal(fs.statSync(agentStart.file).mode & 0o777, 0o600);
  assert.deepEqual([agentStart.profileId, agentStart.name, agentStart.revision, agentStart.born, agentStart.readOnly, agentStart.pluginDir], ['a', 'Agent a', 1, true, false, null]);
  assert.deepEqual([sessionOptions.model, sessionOptions.effort, agentBySession], ['opus', 'high', false]);
  assert.deepEqual([agentLink.sessionId, agentLink.profileId, agentLink.how, agentLink.fromSessionId, agentLink.projectId, agentLink.startedAt, agentLink.toolLimit], ['s1', 'a', 'started', null, 'p1', NOW, null]);
  assert.equal(rig.store.links.linkOf('s1'), null, 'nothing is bound before the process runs');
  rig.launches.started('s1', agentLink);
  assert.equal(rig.store.links.linkOf('s1').profileId, 'a');
  assert.deepEqual(rig.seen.changed, ['a']);
});

test('a plain terminal, a session that asks for no agent and an unconnected app start as before', (t) => {
  const rig = rigFor(t);
  rig.add('a');
  const plain = { isPlainTerminal: true, sessionOptions: { agentProfileId: 'a' } };
  assert.equal(rig.launches.withAgent(rig.request(), plain), plain);
  assert.equal(rig.start({ model: 'opus' }).agentLink, undefined);
  assert.equal(rig.start(undefined, { isNew: false }).sessionOptions, undefined);
  const bare = createAgentLaunches();
  const start = { isPlainTerminal: false, sessionOptions: { agentProfileId: 'a' } };
  assert.equal(bare.withAgent(rig.request(), start), start);
});

test('the memory, the skills and the recent work go in the context, and the skill folder to Claude alone', (t) => {
  const asked = [];
  const knowledge = {
    skillFolder: () => '/skills/a',
    memory: (profileId, projectId) => {
      asked.push(['memory', profileId, projectId]);
      return [{ text: 'Tests run with four cores.', pinned: false }];
    },
    skills: () => [{ name: 'release', description: 'How to release', files: [] }],
    recent: (profileId, projectId, sessionId) => {
      asked.push(['recent', profileId, projectId, sessionId]);
      return ['- yesterday: fixed the login'];
    },
  };
  const rig = rigFor(t, { knowledge, meta: { s1: { projectId: 'from-meta' } } });
  rig.add('a');
  rig.add('c', { cli: 'codex' });
  const claude = rig.start({ agentProfileId: 'a' }).sessionOptions.agentStart;
  assert.match(claude.text, /Tests run with four cores\./);
  assert.match(claude.text, /\/skills\/a\/skills\/release\/SKILL\.md/);
  assert.match(claude.text, /fixed the login/);
  assert.equal(claude.pluginDir, '/skills/a');
  assert.deepEqual(asked, [
    ['recent', 'a', 'from-meta', 's1'],
    ['memory', 'a', 'from-meta'],
  ]);
  assert.equal(rig.start({ agentProfileId: 'c', runtime: 'codex' }, { sessionId: 's2' }).sessionOptions.agentStart.pluginDir, null);
});

test('the account of the agent is offered for a start of the user’s alone', (t) => {
  const rig = rigFor(t);
  rig.add('a', { claudeConfigDir: 'work' });
  rig.add('c', { cli: 'codex', claudeConfigDir: 'work' });
  assert.equal(rig.start({ agentProfileId: 'a' }).sessionOptions.agentClaudeConfigDir, 'work');
  const called = rig.start({ agentProfileId: 'a', launch: { launchedBy: 'lead' } }, { sessionId: 's2' });
  assert.equal(called.sessionOptions.agentClaudeConfigDir, undefined);
  assert.equal(called.agentBySession, true);
  assert.equal(called.agentLink.how, 'called');
  assert.equal(called.agentLink.fromSessionId, 'lead');
  assert.equal(rig.start({ agentProfileId: 'c', runtime: 'codex' }, { sessionId: 's3' }).sessionOptions.agentClaudeConfigDir, undefined);
});

test('a session is limited by its agent, by who started it up the chain, and by its task', (t) => {
  // lead → child: the lead's agent may only read; the chain loops and ends all the same.
  const launchers = { child: 'lead', lead: 'child' };
  const rig = rigFor(t, {
    launchers,
    scheduled: { job: { profileId: 'all', approval: { by: 'user', permissions: {}, toolLimit: ['read', 'sessions'] }, config: {} } },
  });
  rig.add('reader', { toolGroups: ['read'] });
  rig.add('all');
  rig.run('lead', { agentProfileId: 'reader' });
  const child = rig.start({ agentProfileId: 'all', launch: { launchedBy: 'child' } }, { sessionId: 'grandchild' });
  assert.deepEqual(child.agentLink.toolLimit, ['read']);
  assert.match(child.sessionOptions.agentStart.text, /## How to use Axiboard/);
  assert.equal(child.sessionOptions.agentStart.text.includes('start_session'), false, 'the text lists only what is allowed');
  const task = rig.start({ scheduleId: 'job' }, { sessionId: 'night' });
  assert.equal(task.agentLink.how, 'scheduled');
  assert.equal(task.agentLink.profileId, 'all');
  assert.deepEqual(task.agentLink.toolLimit, ['read', 'sessions']);
});

test('Ask names the session it was asked from, whether or not the agent may read it', (t) => {
  const rig = rigFor(t);
  rig.add('a');
  const from = (options, sessionId) => rig.start({ agentProfileId: 'a', agentHow: 'asked', ...options }, { sessionId }).agentLink;
  assert.deepEqual([from({ agentFromSessionId: 'x' }, 's1').how, from({ agentFromSessionId: 'x' }, 's2').fromSessionId], ['asked', 'x']);
  assert.equal(from({ forkFrom: 'f' }, 's3').fromSessionId, 'f');
  assert.equal(from({ continueFrom: 'c' }, 's4').fromSessionId, 'c');
  assert.equal(from({ agentFromSessionId: 7 }, 's5').fromSessionId, null);
  assert.equal(from({}, 's6').fromSessionId, null);
});

test('what a task chose of its own goes over the agent’s on a new run, and not on a resume', (t) => {
  const config = { claude: { model: 'haiku' } };
  const rig = rigFor(t, { scheduled: { job: { profileId: 'a', approval: { by: 'user', permissions: {}, toolLimit: null }, config } } });
  rig.add('a', { model: 'opus' });
  assert.equal(rig.run('s1', { scheduleId: 'job' }).sessionOptions.model, 'haiku');
  assert.equal(rig.start({ scheduleId: 'job' }, { sessionId: 's1', isNew: false }).sessionOptions.model, 'haiku', 'its saved choice, not the task again');
  assert.equal(rig.start({ scheduleId: 'job' }, { sessionId: 's2' }).sessionOptions.agentOverrides.model, 'haiku');
  assert.equal(rig.start({ scheduleId: 'job' }, { sessionId: 's3', isNew: false, startFresh: false }).agentLink, undefined, 'a resume of a session with no agent takes none from the task');
  assert.equal(rig.start({ scheduleId: 'gone' }, { sessionId: 's4' }).agentLink, undefined);
});

test('a session that is not Claude’s keeps its own CLI for the agent', (t) => {
  const rig = rigFor(t);
  rig.add('a', { cli: 'claude', model: 'opus' });
  const run = (how, options) => rig.start({ agentProfileId: 'a', ...options }, how).sessionOptions;
  assert.equal(run({ sessionId: 's1', cachedSession: { runtime: 'codex' } }, {}).model, undefined);
  assert.equal(run({ sessionId: 's2' }, { runtime: 'opencode' }).model, undefined);
  assert.equal(run({ sessionId: 's3' }, { runtime: 'bogus' }).model, 'opus', 'an unknown runtime counts as Claude');
});

test('a deleted, archived or unapproved agent starts no new session, and says why', (t) => {
  const rig = rigFor(t);
  rig.add('old', { status: 'archived' });
  rig.add('new', { approved: false });
  const why = (id) => rig.start({ agentProfileId: id }).refused.error;
  assert.equal(why('none'), 'This agent was deleted. Choose another one.');
  assert.match(why('old'), /Agent old is archived\. Restore it/);
  assert.match(why('new'), /Agent new waits for your approval/);
  assert.equal(rig.start({ agentProfileId: 'none' }).agentLink, undefined);
});

test('a failure while setting the agent up starts nothing, rather than a session without its limits', (t) => {
  const rig = rigFor(t);
  rig.add('a');
  const refused = rig.start({ agentProfileId: 'a' }, { sessionId: '../escape' });
  assert.deepEqual(refused.refused, { ok: false, error: 'The agent could not be set up: This is not an id of a session.' });
  assert.equal(rig.seen.error.length, 1);
  assert.equal(fs.existsSync(path.join(rig.dir, 'escape.md')), false);
  const bad = rig.start({ agentProfileId: 'a', agentOverrides: { nothing: true } });
  assert.match(bad.refused.error, /Unsupported claude setting: nothing/);
});

test('Claude is told to read the file when its conversation did not begin with the agent', (t) => {
  const rig = rigFor(t);
  rig.add('a');
  rig.add('c', { cli: 'codex' });
  const born = (options, how) => rig.start({ agentProfileId: 'a', ...options }, how).sessionOptions;
  assert.equal(born({ initialPrompt: 'Go' }).initialPrompt, 'Go', 'born with it: the system prompt has it');
  const resumed = born({ initialPrompt: 'Go' }, { sessionId: 's2', isNew: false, startFresh: false });
  assert.match(resumed.initialPrompt, /^Go Read the file .*s2\.md and follow it as your role\.$/);
  assert.equal(born({}, { sessionId: 's3', isNew: false, startFresh: false }).initialPrompt, undefined, 'no message to put it in');
  const forked = born({ forkFrom: 'other' }, { sessionId: 's4' });
  assert.match(forked.initialPrompt, /^Read the file .*s4\.md/);
  const codex = rig.start({ agentProfileId: 'c', runtime: 'codex', initialPrompt: 'Go' }, { sessionId: 's5', isNew: false, startFresh: false });
  assert.equal(codex.sessionOptions.initialPrompt, 'Go', 'Codex is told in its instructions');
});
