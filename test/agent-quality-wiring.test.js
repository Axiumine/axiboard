// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The reviews, rules, tries and notes of the agents as the app puts them together (app/agent-quality-wiring.ts with
// agents/quality/ipc.ts): what a window may ask, what the merge queue and the factory are told, and how a try starts.
// No CLI is run: the closed question is answered here.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { agent, qualityWorld, git, branchRepo, commit, ownGitConfig, head, write } = require('./helpers/agent-quality-world');
const { fakeIpc } = require('../testing/fake-ipc');
const { lastChoice } = require('../testing/last-choice');
const paths = require('../testing/paths');

const { wireAgentQuality } = require(paths.file('src/main/app/agent-quality-wiring.ts'));
const { qualityHooks } = require(paths.file('src/main/agents/quality/hooks.ts'));
const { CliQuestions } = require(paths.file('src/main/reasoning/cli-question.ts'));
const { ActivityStore } = require(paths.file('src/main/activity/store.ts'));
const { SessionPullRequests } = require(paths.file('src/main/session-pull-requests.ts'));

ownGitConfig();

const PASS = JSON.stringify({ verdict: 'pass', summary: 'Fine.', findings: [] });
const said = (type, text) => ({ type, message: { role: type, content: type === 'user' ? text : [{ type: 'text', text }] } });

function app({ profiles = [agent('a'), agent('b', { cli: 'codex', instructions: ' Mind the logs. ' }), agent('o', { cli: 'opencode' }), agent('old', { status: 'archived' }), agent('new', { approved: false })], enabled = ['claude', 'codex', 'opencode'], settingsFor = () => ({}) } = {}) {
  const base = qualityWorld(profiles);
  // The tables of the activity and of the pull requests, which the report of a session reads.
  const stores = [new ActivityStore(base.database), new SessionPullRequests(base.database)];
  const repo = branchRepo();
  const lib = branchRepo({ 'lib.txt': 'l\n' }, 'lib-work');
  const notes = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'quality-notes-')));
  const projects = { p1: { id: 'p1', root: repo.root }, p2: { id: 'p2', root: notes } };
  const attached = { p1: [lib.root], p2: [repo.root, path.join(notes, 'plain')] };
  const sessions = new Map([['s1', { sessionId: 's1', projectPath: repo.root, runtime: 'claude' }]]);
  const memories = new Map();
  const transcripts = new Map([['s1', [said('user', 'Please add it.'), said('assistant', 'Added. Shall I go on?')]]]);
  const seen = { archived: [], changed: 0, launched: [], carried: [], errors: [], asked: [], counts: [], used: [], reset: false };
  const state = { running: [], states: [], launch: null, carry: async () => {}, plan: { error: 'none' } };
  let sink;
  const { ipcMain, invoke } = fakeIpc();
  wireAgentQuality({
    ipcMain,
    db: {
      database: base.database,
      getCachedSessionInfo: (id) => sessions.get(id) ?? null,
      getMeta: (id) => (id === 's1' ? { projectId: 'p1' } : null),
      getProject: (id) => projects[id] ?? null,
      listProjects: () => Object.values(projects),
      listProjectFolders: (id) => (attached[id] ?? []).map((folder) => ({ path: folder })),
      setArchived: (id, value) => seen.archived.push([id, value]),
    },
    agents: { store: { get: base.profile }, isSame: () => !seen.reset, noteUse: (id) => seen.used.push(id), knowledge: { memory: (profileId) => memories.get(profileId) ?? [] } },
    host: {
      running: () => state.running,
      settingsFor,
      createWorktree: async (_projectId, spec) => {
        const folder = path.join(path.dirname(String(spec.repoPath)), String(spec.branch).replaceAll('/', '-'));
        git(String(spec.repoPath), 'worktree', 'add', '--quiet', '-b', String(spec.branch), folder);
        return { worktree: { path: folder, branch: spec.branch, mainPath: spec.repoPath }, ...state.made };
      },
      carryAnswers: async (from, to) => {
        seen.carried.push([from, to]);
        return await state.carry();
      },
      launcher: {
        launch: async (asked, extra) => {
          seen.launched.push({ asked, extra });
          return state.launch ?? { sessionId: `run-${seen.launched.length}` };
        },
      },
    },
    states: () => state.states,
    transcripts: {
      lastMessages: async (row, count, fold) => {
        seen.counts.push(count);
        return fold(transcripts.get(row.sessionId) ?? [], count);
      },
    },
    planTools: () => ({ read: () => state.plan }),
    consult: {},
    isCliEnabled: (cli) => enabled.includes(cli),
    addSink: (next) => {
      sink = next;
    },
    projectsChanged: () => {
      seen.changed += 1;
    },
    log: { error: (...args) => seen.errors.push(args) },
  });
  return { ...base, stores, repo, lib, notes, seen, state, invoke, sessions, memories, transcripts, sink: (...args) => sink(...args) };
}

const answer = (t, text = PASS) =>
  t.mock.method(CliQuestions.prototype, 'ask', async (question) => {
    answer.last = question;
    return text;
  });

test('a review takes the first request, the open phases of the plan and the running folder of the session', async (t) => {
  const w = app();
  answer(t);
  write(w.lib.root, { 'lib.txt': 'changed\n' });
  w.state.plan = {
    phases: [
      {
        title: 'Open phase',
        done: false,
        items: [
          { text: 'left', done: false },
          { text: 'made', done: true },
        ],
      },
      { title: 'Done phase', done: true, items: [] },
      { title: 'Archived phase', done: false, archivedAt: '2026-01-01', items: [] },
    ],
  };
  // The session runs in the attached repository now, whatever its transcript says.
  w.state.running = [{ sessionId: 's1', folder: w.lib.root }];
  const review = await w.invoke('ask-agent-review', { sessionId: 's1', profileId: 'a' });
  assert.deepEqual([review.verdict, review.folder, review.projectId, review.branch], ['pass', w.lib.root, 'p1', 'lib-work']);
  assert.deepEqual(w.seen.used, ['a']);
  // One that was reset while it read is not used by it.
  w.seen.reset = true;
  await w.invoke('ask-agent-review', { sessionId: 's1', profileId: 'a' });
  assert.deepEqual(w.seen.used, ['a']);
  assert.match(answer.last.user, /## What was asked\nPlease add it\.\n\n## The plan\nOpen phase\n {2}\[ ] left\n {2}\[x] made\n\n## Files changed/);
  assert.doesNotMatch(answer.last.user, /Done phase|Archived phase/);
  assert.ok(w.seen.counts.includes(1000), 'the whole beginning of the transcript is read');
  assert.equal((await w.invoke('get-agent-reviews', 's1')).length, 2);
});

test('a session started in the project folder is reviewed in the attached repository that changed', async (t) => {
  const w = app();
  answer(t);
  write(w.lib.root, { 'lib.txt': 'changed\n' });
  const preview = await w.invoke('preview-agent-review', { sessionId: 's1', profileId: 'a' });
  assert.deepEqual([preview.folder, preview.folders], [w.lib.root, [w.repo.root, w.lib.root]]);
  w.transcripts.clear();
  await w.invoke('ask-agent-review', { sessionId: 's1', profileId: 'a' });
  assert.match(answer.last.user, /## What was asked\nNot known\.\n\n## The plan\nThere is none\./);
});

test('a session just started is reviewed before anything is read of its conversation', async (t) => {
  const w = app();
  answer(t);
  write(w.lib.root, { 'lib.txt': 'changed\n' });
  w.state.running = [{ sessionId: 'fresh', folder: w.lib.root }];
  w.state.states = [{ sessionId: 'fresh', runtime: 'claude', projectId: 'p1' }];
  const review = await w.invoke('ask-agent-review', { sessionId: 'fresh', profileId: 'a' });
  assert.deepEqual([review.verdict, review.folder, review.projectId], ['pass', w.lib.root, 'p1']);
  assert.match(answer.last.user, /## What was asked\nNot known\./);
  // Another CLI than the one that does the work judges it, as for any session.
  assert.equal((await w.invoke('preview-agent-review', { sessionId: 'fresh', profileId: 'a' })).sameCli, false);
  // Started with no project named, it is of the project that has its folder.
  w.state.states = [{ sessionId: 'fresh', runtime: 'claude', projectId: null }];
  assert.equal((await w.invoke('preview-agent-review', { sessionId: 'fresh', profileId: 'a' })).folder, w.lib.root);
  // A terminal has no CLI, so nothing of it is judged.
  w.state.states = [{ sessionId: 'fresh', runtime: null, projectId: 'p1' }];
  assert.match((await w.invoke('preview-agent-review', { sessionId: 'fresh', profileId: 'a' })).error, /not in a project/);
});

test('a session nobody knows, or in no project, has nothing to review', async () => {
  const w = app();
  w.sessions.set('loose', { sessionId: 'loose', projectPath: '/elsewhere', runtime: 'claude' });
  for (const sessionId of ['gone', 'loose']) assert.match((await w.invoke('preview-agent-review', { sessionId, profileId: 'a' })).error, /not in a project/);
  assert.deepEqual(await w.invoke('get-agent-reviews', 'gone'), []);
  // A repository that cannot be read answers no verdicts rather than an error.
  w.store.addReview({ id: 'r', projectId: 'p1', folder: w.lib.root, branch: '', commit: 'c', dirty: '', profileId: 'a', profileName: 'A', cli: 'claude', verdict: 'pass', summary: '', findings: [], at: 'now' });
  fs.rmSync(path.join(w.lib.root, '.git'), { recursive: true });
  fs.mkdirSync(path.join(w.lib.root, '.git'));
  assert.deepEqual(await w.invoke('get-agent-reviews', 's1'), []);
});

test('the rules and roles of a project are kept only for a project, a known role and an agent there is', async () => {
  const w = app();
  const rules = [{ pattern: '', profileId: 'a' }];
  assert.deepEqual(await w.invoke('set-agent-landing-rules', 'zz', rules), { error: 'There is no such project.' });
  assert.deepEqual(await w.invoke('set-agent-landing-rules', 'p1', [{ pattern: '', profileId: 'gone' }]), { error: 'This rule is not complete.' });
  assert.deepEqual(await w.invoke('set-agent-landing-rules', 'p1', rules), { ok: true });
  for (const [project, role, profile, error] of [
    ['p1', 'boss', 'a', /no such role/],
    ['p1', 'factory:boss', 'a', /no such role/],
    ['p1', null, 'a', /no such role/],
    ['p1', 'fixer', 'gone', /no such agent/],
    ['p1', 'fixer', 5, /no such agent/],
    [7, 'fixer', 'a', /no such project/],
  ]) {
    assert.match((await w.invoke('set-agent-project-role', project, role, profile)).error, error);
  }
  assert.deepEqual(await w.invoke('set-agent-project-role', 'p1', 'fixer', 'a'), { ok: true });
  assert.deepEqual(await w.invoke('set-agent-project-role', 'p1', 'factory:ux', 'b'), { ok: true });
  assert.deepEqual(await w.invoke('set-agent-project-role', 'p1', 'factory:ux', null), { ok: true });
  const settings = await w.invoke('get-agent-landing-settings', 'p1');
  assert.deepEqual([settings.rules.map((rule) => ({ ...rule })), settings.roles], [rules, { fixer: 'a' }]);
  assert.match((await w.invoke('get-agent-landing-settings', 'zz')).error, /no such project/);
});

test('a window may check and pass over a rule only for a folder of the project', async (t) => {
  const w = app();
  answer(t);
  commit(w.repo.root, { 'x.txt': 'x\n' });
  await w.invoke('set-agent-landing-rules', 'p1', [{ pattern: '', profileId: 'a' }]);
  const request = { projectId: 'p1', folderPath: w.repo.root, commit: head(w.repo.root) };
  assert.equal((await w.invoke('check-agent-landing', request)).ok, false);
  assert.deepEqual(await w.invoke('check-agent-landing', { ...request, folderPath: os.tmpdir() }), { error: 'This folder is not of the project.' });
  // A project with no rule is never held, whatever cannot be read of it.
  assert.deepEqual(await w.invoke('check-agent-landing', { ...request, projectId: 'zz' }), { ok: true });
  const preview = await w.invoke('preview-agent-review', { sessionId: 's1', profileId: 'a', folder: w.repo.root });
  assert.match(preview.landing.reason, /no pass from Agent a/);
  assert.match(await qualityHooks.landingRefusal({ projectId: 'p1', folder: w.repo.root, commit: request.commit }), /no pass/);
  assert.match((await w.invoke('allow-agent-landing', {})).error, /not a commit/);
  assert.deepEqual(await w.invoke('allow-agent-landing', request), { ok: true });
  assert.deepEqual(await w.invoke('check-agent-landing', request), { ok: true });
});

test('only an agent that can start takes a role, and the factory is told its instructions and what it remembers', async () => {
  const w = app();
  assert.equal(qualityHooks.projectAgent('p1', 'fixer'), null);
  assert.equal(qualityHooks.factoryText('p1', 'code'), '');
  for (const id of ['old', 'new']) {
    w.store.setRole('p1', 'fixer', id);
    w.store.setRole('p1', 'factory:code', id);
    assert.equal(qualityHooks.projectAgent('p1', 'fixer'), null);
    assert.equal(qualityHooks.factoryText('p1', 'code'), '');
  }
  w.store.setRole('p1', 'fixer', 'gone');
  w.store.setRole('p1', 'factory:code', 'gone');
  assert.equal(qualityHooks.projectAgent('p1', 'fixer'), null);
  assert.equal(qualityHooks.factoryText('p1', 'code'), '');
  w.store.setRole('p1', 'fixer', 'b');
  w.store.setRole('p1', 'factory:code', 'b');
  assert.deepEqual(qualityHooks.projectAgent('p1', 'fixer'), { id: 'b', cli: 'codex' });
  assert.deepEqual(w.seen.used, [], 'none that could not start was used');
  assert.match(qualityHooks.factoryText('p1', 'code'), /Also judge as the agent "Agent b"\n.*do not change what you may do.*\n\nMind the logs\.$/);
  w.memories.set('b', [{ text: 'first' }, { text: 'x'.repeat(100_000) }]);
  const told = qualityHooks.factoryText('p1', 'code');
  assert.match(told, /What it remembers:\n- first\n- x/);
  assert.ok(told.length < 50_000, 'the memory is kept within its budget');
  assert.deepEqual(w.seen.used, ['b', 'b']);
});

test('a session given a condition is reported with what Axiboard saw and what it says', async () => {
  const w = app();
  assert.equal(await qualityHooks.goalReport('s1'), null);
  qualityHooks.goalSet('s1', 'tests pass');
  const report = await qualityHooks.goalReport('s1');
  assert.deepEqual(report, { sessionId: 's1', doneWhen: 'tests pass', seenByAxiboard: { commands: [], files: [], pullRequests: [] }, saidByTheSession: 'Added. Shall I go on?' });
  // A session with no transcript yet says nothing, and the condition follows it to its real id.
  qualityHooks.goalSet('new-1', 'done');
  w.sink('session-detected', ['new-1', 'real-1']);
  w.sink('session-forked', ['real-1', 'real-2']);
  w.sink('other', ['real-2', 'no']);
  w.sink('session-detected', [null, 'x']);
  w.sink('session-detected', ['real-2', 4]);
  assert.equal((await qualityHooks.goalReport('real-2')).saidByTheSession, '');
});

test('the note of a session back from Later is shown until it is dismissed', async () => {
  const w = app();
  qualityHooks.backFromLater('s1', 'check the logs');
  assert.deepEqual(await w.invoke('get-agent-resume-note', 's1'), { note: 'check the logs', lastSentence: 'Shall I go on?', files: [], pullRequests: [] });
  assert.equal(await w.invoke('get-agent-resume-note', 'other'), null);
  assert.deepEqual(await w.invoke('dismiss-agent-resume-note', 3), { ok: true });
  assert.ok(await w.invoke('get-agent-resume-note', 's1'));
  assert.deepEqual(await w.invoke('dismiss-agent-resume-note', 's1'), { ok: true });
  assert.equal(await w.invoke('get-agent-resume-note', 's1'), null);
  qualityHooks.backFromLater('s1', 'again');
  w.database.exec('DROP TABLE activity_actions');
  assert.equal(await w.invoke('get-agent-resume-note', 's1'), null, 'a note that cannot be read is not shown');
});

test('a try offers only the folders that are git repositories, and starts each agent in a worktree of its own', async () => {
  const w = app();
  assert.deepEqual(await w.invoke('get-agent-duel-repositories', 'p2'), [w.repo.root]);
  assert.deepEqual(await w.invoke('get-agent-duel-repositories', 'zz'), []);
  assert.deepEqual(await w.invoke('get-agent-duel-repositories', 9), []);
  w.state.carry = async () => {
    throw new Error('locked');
  };
  const started = await w.invoke('start-agent-duel', { projectId: 'p1', title: 'try', prompt: 'Do it', profileIds: ['a', 'b'] });
  assert.deepEqual(started, { sessionId: 'run-1' });
  const [claude, codex] = w.seen.launched;
  assert.deepEqual([claude.asked.mode, claude.asked.runtime, claude.asked.projectId, claude.asked.options.agentProfileId, claude.asked.options.agentHow, claude.asked.options.worktree], ['new', 'claude', 'p1', 'a', 'started', false]);
  assert.deepEqual([codex.asked.runtime, codex.asked.options.agentProfileId, 'worktree' in codex.asked.options], ['codex', 'b', false]);
  assert.deepEqual([claude.extra, codex.extra], [{}, {}], 'a try the user starts is linked to no session');
  assert.match(claude.asked.initialPrompt, /Do it/);
  assert.notEqual(claude.asked.projectPath, codex.asked.projectPath);
  // The answers of Claude Code alone are carried, and a failure to do it does not stop the start.
  assert.equal(w.seen.carried.length, 1);
  assert.equal(w.seen.errors.length, 1);
  w.state.running = [{ sessionId: 'run-2', folder: codex.asked.projectPath }];
  const view = await w.invoke('get-agent-duel', 'run-1');
  assert.deepEqual(
    view.sides.map((side) => [side.running, side.files]),
    [
      [false, []],
      [true, []],
    ],
  );
  assert.deepEqual(await w.invoke('keep-agent-duel', view.id, 0), { ok: true });
  assert.deepEqual([w.seen.archived, w.seen.changed], [[['run-2', true]], 1]);
  assert.deepEqual(await w.invoke('keep-agent-duel', 'x', 0), { error: 'There is no such try.' });
});

test('each side of a try starts with the last permissions the user chose, and leaves them as they were', async () => {
  const choice = await lastChoice({ permissionMode: 'bypassPermissions', codexSandbox: 'danger-full-access', codexApproval: 'never' });
  const w = app({ settingsFor: choice.settingsFor });
  await w.invoke('start-agent-duel', { projectId: 'p1', prompt: 'Do it', profileIds: ['a', 'b'] });
  const [claude, codex] = w.seen.launched.map(({ asked }) => asked.options);
  assert.deepEqual([claude.permissionMode, codex.codexSandbox, codex.codexApproval], ['bypassPermissions', 'danger-full-access', 'never']);
  assert.ok(choice.isAsSaved());
});

test('the setup command of a new worktree goes with the start, and a CLI that is off or a start that fails is told', async () => {
  const off = app({ enabled: ['claude'] });
  assert.match((await off.invoke('start-agent-duel', { projectId: 'p1', prompt: 'x', profileIds: ['b', 'a'] })).error, /Agent b could not start: Its CLI is turned off/);
  assert.equal(off.seen.launched.length, 0);
  const w = app();
  w.state.made = { postCreateForAgents: true, postCreateCmd: 'npm ci' };
  w.state.launch = { error: 'no room' };
  assert.match((await w.invoke('start-agent-duel', { projectId: 'p1', prompt: 'x', profileIds: ['a', 'b'] })).error, /could not start: no room$/);
  const [{ extra }] = w.seen.launched;
  assert.equal(extra.setup?.command ?? (process.platform === 'win32' ? 'npm ci' : null), 'npm ci');
});

test('a rule left by a project that is gone lets no folder through', async () => {
  const w = app();
  w.store.setRules('zz', [{ pattern: '', profileId: 'a' }]);
  const request = { projectId: 'zz', folderPath: w.repo.root, commit: head(w.repo.root) };
  assert.deepEqual(await w.invoke('check-agent-landing', request), { error: 'This folder is not of the project.' });
});
