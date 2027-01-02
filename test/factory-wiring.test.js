// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The software factory as main.ts builds it (src/main/app/factory-wiring.ts), on fakes of everything it reaches: the
// database is in memory, git, gh, the usage endpoint and the shell are scripted, and the engine, the stage runner and the
// job files are the real ones. A todo goes from the queue to a ready branch through the real stages.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const paths = require('../testing/paths');
const { fakeIpc } = require('../testing/fake-ipc');
const { BUILDER, FAILED, GITHUB, MERGED, OUTPUTS, SETTINGS, claudePrompt, enable, jobsOf, quiet, rig, saveOther, savePrReady, stageOf, until, untilAsync } = require('../testing/factory-wiring-rig');

const { createFactory, notifyOf, openSessionOf } = require(paths.file('src/main/app/factory-wiring'));

test('the eight channels of the tab are registered, and the engine answers them', async (t) => {
  const r = rig(t);
  assert.deepEqual([...r.ipc.handlers.keys()].sort(), ['ask-factory', 'factory-action', 'factory-models', 'factory-preflight', 'get-factory-state', 'get-factory-work-items', 'read-factory-job-file', 'save-factory-settings']);
  const state = await r.ipc.invoke('get-factory-state', 'p1');
  assert.equal(state.projectId, 'p1');
  assert.equal(state.settings.enabled, false);
  assert.deepEqual(await r.ipc.invoke('get-factory-state', 'nope'), { error: 'There is no such project.' });
  assert.deepEqual(
    (await r.ipc.invoke('get-factory-work-items', 'p1', 'todo')).map((item) => item.key),
    ['todo:t1'],
  );
  assert.deepEqual(await r.ipc.invoke('get-factory-work-items', 'p1', 'issue'), []);
});

test('a todo goes through intake, spec, build, gate, review and approval to a ready branch, through the shell', async (t) => {
  const r = rig(t);
  saveOther(r, '1', 'merged');
  saveOther(r, '2', 'needs-info');
  await enable(r);
  const queued = await r.ipc.invoke('factory-action', 'p1', { op: 'enqueue', keys: ['todo:t1'] });
  await until(() => jobsOf(r).some((one) => one.stage === 'pr-ready'), 'pr-ready');
  const job = jobsOf(r).find((one) => one.stage === 'pr-ready');
  assert.deepEqual(queued, { ok: true, jobs: [job.id] });
  assert.match(claudePrompt(r, 0), /todo:2: Other 2/);
  assert.doesNotMatch(claudePrompt(r, 0), /todo:1: Other 1/);
  assert.equal(job.folder, '/repo');
  assert.equal(job.builderSessionId, BUILDER);
  const worktree = path.join(r.dataDir, 'factory', 'worktrees', 'p1', job.id);
  assert.deepEqual(
    r.git.find(([args]) => args[0] === 'worktree'),
    [['worktree', 'add', '-b', `job/${job.id}`, worktree, 'main'], '/repo'],
  );
  assert.equal(r.git.find(([args]) => args[0] === 'diff' && args.at(-1) === 'main...HEAD')?.[1], worktree);
  const claude = r.shell.filter((spec) => spec.binary === '/opt/bin/claude');
  assert.equal(claude.length, 5);
  assert.equal(claude[0].cwd, '/repo');
  assert.equal(claude[1].cwd, worktree);
  assert.equal(claude[0].launch.shell, '/bin/bash');
  assert.deepEqual(claude[0].launch.envFiles, ['/repo/.axiboard.env']);
  assert.equal(claude[0].launch.accountPrefix, 'export CLAUDE_CONFIG_DIR=x; ');
  assert.equal(claude[0].env.CLAUDE_CONFIG_DIR, '/home/me/.claude-work');
  assert.deepEqual(
    r.shell.filter((spec) => spec.binary === 'sh').map((spec) => [spec.args[1].replace(/echo (axiboard-output-[0-9a-f-]+); echo \1 >&2; /, ''), spec.cwd]),
    [
      ['npm ci', worktree],
      ['npm test', worktree],
    ],
  );
  assert.match(fs.readFileSync(path.join(r.dataDir, 'factory', 'jobs', 'p1', job.id, 'intake.log'), 'utf8'), /"type":"result"/);
  assert.ok(r.seen.usage >= 1);
  assert.deepEqual(r.emitted.at(-1), ['factory-changed', 'p1']);
  assert.equal(r.seen.awake[0], 'prevent-app-suspension', 'the computer stays awake while a stage runs');
  await until(() => r.seen.awake.at(-1) === 7, 'the computer may sleep again');
  assert.deepEqual(r.sent.at(-1), [BUILDER, { kind: 'agent', title: 'Factory: Alpha', body: `Branch ready: ${job.item.title}` }, { always: false }]);
});

test("with no claude found on the computer a stage still runs it by name, through the user's own shell", async (t) => {
  const r = rig(t, { noClaude: true, runs: ['fail'] });
  await enable(r);
  await r.ipc.invoke('factory-action', 'p1', { op: 'enqueue', keys: ['todo:t1'] });
  await until(() => r.shell.length > 0, 'a run');
  assert.equal(r.shell[0].binary, 'claude');
});

test("the builder session of a job opens as a session of its own; the launcher's refusal is the answer", async (t) => {
  const r = rig(t);
  await enable(r);
  await r.ipc.invoke('factory-action', 'p1', { op: 'enqueue', keys: ['todo:t1'] });
  await until(() => stageOf(r) === 'pr-ready', 'pr-ready');
  const [job] = jobsOf(r);
  assert.deepEqual(await r.ipc.invoke('factory-action', 'p1', { op: 'open-session', jobId: job.id }), { ok: true });
  assert.deepEqual(r.launched, [{ mode: 'resume', sessionId: BUILDER }]);
  r.deps.sessionLauncher.launch = async () => ({ error: 'Session not found' });
  assert.deepEqual(await r.ipc.invoke('factory-action', 'p1', { op: 'open-session', jobId: job.id }), { error: 'Session not found' });
});

test('a job whose builder never started a session has none to open', async (t) => {
  const r = rig(t);
  assert.deepEqual(await openSessionOf(r.deps)({ id: '001-a', projectId: 'p1' }), { error: 'The builder has not started a session for this job.' });
  assert.deepEqual(r.launched, []);
});

test('a stage that cannot run puts the job in front of the user, who is told through the notification centre', async (t) => {
  const r = rig(t, { runs: ['fail'], send: { error: 'Notifications from agents are turned off.' } });
  await enable(r);
  await r.ipc.invoke('factory-action', 'p1', { op: 'enqueue', keys: ['todo:t1'] });
  await until(() => stageOf(r) === 'needs-human' && r.sent.length > 0, 'needs-human');
  const [job] = jobsOf(r);
  assert.equal(job.humanReason, 'error');
  assert.equal(r.sent.at(-1)[0], `factory-${job.id}`);
  assert.equal(r.sent.at(-1)[1].title, 'Factory: Alpha');
  assert.match(r.sent.at(-1)[1].body, /^Needs your decision: .*boom/);
  assert.deepEqual(r.sent.at(-1)[2], { always: false }, 'the ordinary notices of a job follow the choice about agents');
  assert.deepEqual(
    r.warned.find(([tag]) => tag === '[factory] notification'),
    ['[factory] notification', 'Notifications from agents are turned off.'],
  );
});

test('turning merging alone on is told through the notification centre, as the project and not as a job, and a refusal of the centre is logged', async (t) => {
  const r = rig(t, { send: { error: 'Notifications from agents are turned off.' } });
  await enable(r);
  assert.deepEqual(await r.ipc.invoke('factory-action', 'p1', { op: 'autonomy', to: 'merge', typed: 'Alpha' }), { ok: true, autonomy: { from: 'assisted', to: 'merge' }, jobs: [] });
  assert.equal(r.sent.length, 1);
  assert.equal(r.sent[0][0], 'factory-p1');
  assert.equal(r.sent[0][1].title, 'Factory: Alpha');
  assert.match(r.sent[0][1].body, /^Merging alone is on: .*To lower it, choose another level of autonomy in the Factory tab/);
  assert.deepEqual(
    r.warned.find(([tag]) => tag === '[factory] notification'),
    ['[factory] notification', 'Notifications from agents are turned off.'],
  );
  assert.deepEqual(r.sent[0][2], { always: true }, 'it is delivered whatever the user chose for agents: a person who did not turn it on must learn of it');
  assert.deepEqual(await r.ipc.invoke('factory-action', 'p1', { op: 'autonomy', to: 'pr' }), { ok: true, autonomy: { from: 'merge', to: 'pr' }, jobs: [] });
  assert.equal(r.sent.length, 1, 'going down tells nothing');
});

test('a merge the engine made alone is told whatever the user chose for agents, and a plain notice of a job is not', () => {
  const sent = [];
  const deps = {
    notifications: {
      send: (...args) => {
        sent.push(args);
        return { id: 1 };
      },
    },
    log: { warn() {} },
  };
  const notify = notifyOf(deps, () => 'Alpha');
  const job = { id: '001-job', builderSessionId: 'builder-1' };
  notify('p1', job, 'merged-alone', 'Merged by itself into main: Item t1.');
  notify('p1', job, 'merged', 'Merged: Item t1');
  assert.deepEqual(sent, [
    ['builder-1', { kind: 'agent', title: 'Factory: Alpha', body: 'Merged by itself into main: Item t1.' }, { always: true }],
    ['builder-1', { kind: 'agent', title: 'Factory: Alpha', body: 'Merged: Item t1' }, { always: false }],
  ]);
});

test('a project removed while its job runs is named by its id in the notification', async (t) => {
  const r = rig(t);
  await enable(r);
  r.io.runShell = async () => {
    r.projects.length = 0;
    return FAILED;
  };
  await r.ipc.invoke('factory-action', 'p1', { op: 'enqueue', keys: ['todo:t1'] });
  await until(() => r.sent.length > 0, 'a notification');
  assert.equal(r.sent[0][1].title, 'Factory: p1');
});

test('the folder of a job is the default one of the settings, else the first git folder of the project, else none', async (t) => {
  const r = rig(t, { runs: ['fail', 'fail', 'fail'] });
  // Stop all leaves a job that waits for a person where it is: this test lets each one go by itself.
  const stopAll = async () => {
    await r.ipc.invoke('factory-action', 'p1', { op: 'stop-all' });
    for (const job of jobsOf(r).filter((one) => one.stage !== 'stopped')) await r.ipc.invoke('factory-action', 'p1', { op: 'job', jobId: job.id, action: { op: 'stop' } });
    await quiet();
  };
  await enable(r, {});
  await r.ipc.invoke('factory-action', 'p1', { op: 'enqueue', keys: ['todo:t1'] });
  assert.equal(jobsOf(r)[0].folder, '/repo');
  await stopAll();
  await r.ipc.invoke('save-factory-settings', 'p1', { defaultFolder: '/chosen' });
  await r.ipc.invoke('factory-action', 'p1', { op: 'enqueue', keys: ['todo:t1'] });
  assert.equal(jobsOf(r).at(-1).folder, '/chosen');
  await stopAll();
  await r.ipc.invoke('save-factory-settings', 'p1', { defaultFolder: '' });
  r.deps.projects.projectGitFolders = () => [];
  assert.deepEqual(await r.ipc.invoke('factory-action', 'p1', { op: 'enqueue', keys: ['todo:t1'] }), { error: 'No folder is set for todo:t1.' });
  r.deps.projects.projectGitFolders = () => {
    throw new Error('Project not found');
  };
  assert.deepEqual(await r.ipc.invoke('factory-action', 'p1', { op: 'enqueue', keys: ['todo:t1'] }), { error: 'No folder is set for todo:t1.' });
});

test('the preflight of a folder reads gh and claude through the app: a folder with no GitHub remote ends at a ready branch', async (t) => {
  const r = rig(t);
  await r.ipc.invoke('save-factory-settings', 'p1', SETTINGS);
  const answer = await r.ipc.invoke('factory-preflight', 'p1', '/repo');
  assert.equal(answer.ok, true);
  assert.equal(answer.local, true);
  assert.equal(answer.maxLevel, 'pr');
  const missing = rig(t, { noClaude: true });
  await missing.ipc.invoke('save-factory-settings', 'p1', SETTINGS);
  const none = await missing.ipc.invoke('factory-preflight', 'p1', '/repo');
  assert.equal(none.ok, false);
  assert.ok(none.items.some((item) => item.key === 'claude' && !item.ok));
});

test('only the GitHub repository that origin is counts: a GitLab origin with a GitHub mirror under another name is a folder with no GitHub remote', async (t) => {
  const view = JSON.stringify({ nameWithOwner: 'o/r', mergeCommitAllowed: true, viewerPermission: 'WRITE' });
  const onOrigin = rig(t, { target: { ...GITHUB, remote: 'origin' }, gh: () => ({ stdout: view, stderr: '', code: 0 }) });
  await onOrigin.ipc.invoke('save-factory-settings', 'p1', SETTINGS);
  assert.equal((await onOrigin.ipc.invoke('factory-preflight', 'p1', '/repo')).local, false);
  // The factory fetches, pushes and reads the base branch of `origin` only: a GitHub remote of another name would get a pull request for a branch pushed elsewhere.
  const mirror = rig(t, { target: { ...GITHUB, remote: 'github' }, gh: () => ({ stdout: view, stderr: '', code: 0 }) });
  await mirror.ipc.invoke('save-factory-settings', 'p1', SETTINGS);
  const answer = await mirror.ipc.invoke('factory-preflight', 'p1', '/repo');
  assert.equal(answer.local, true);
  assert.equal(
    answer.items.some((item) => item.key === 'gh'),
    false,
  );
  assert.deepEqual(mirror.gh, []);
});

test("a GitHub origin is the repository of the folder even when gh's default repository names another remote", async (t) => {
  const view = JSON.stringify({ nameWithOwner: 'o/r', mergeCommitAllowed: true, viewerPermission: 'WRITE' });
  const asked = [];
  // `gh repo set-default` marked upstream: asked for no remote, the resolver answers upstream; asked for origin, origin itself.
  const targetFor = async (_folder, remote) => {
    asked.push(remote);
    return { target: remote === 'origin' ? { ...GITHUB, remote: 'origin' } : { ...GITHUB, remote: 'upstream' } };
  };
  const r = rig(t, { targetFor, gh: () => ({ stdout: view, stderr: '', code: 0 }) });
  await r.ipc.invoke('save-factory-settings', 'p1', SETTINGS);
  const answer = await r.ipc.invoke('factory-preflight', 'p1', '/repo');
  assert.equal(answer.local, false, 'a GitHub origin never makes the folder local');
  assert.ok(asked.length > 0 && asked.every((remote) => remote === 'origin'), 'the resolver is asked for origin');
});

test('a pull request people merged ends its job, and the plan entry is ticked as the factory', async (t) => {
  const r = rig(t, { target: GITHUB, gh: () => MERGED });
  savePrReady(r);
  await enable(r);
  await until(() => stageOf(r) === 'merged', 'merged');
  assert.deepEqual(r.applied, [['p1', [{ op: 'set_done', id: 't1', done: true }], 'factory']]);
  assert.ok(r.gh.some((args) => args[0] === 'pr' && args.includes('o/r')));
});

test('a plan entry that cannot be ticked is logged, and the job stays merged', async (t) => {
  const r = rig(t, { target: GITHUB, gh: () => MERGED, applied: { ok: false, error: 'The phase is gone.' } });
  savePrReady(r);
  await enable(r);
  await until(() => stageOf(r) === 'merged', 'merged');
  assert.ok(r.warned.some(([tag, message]) => tag === '[factory]' && /plan t1: The phase is gone\./.test(message)));
});

test("a change of a project's plan wakes the engine; other events, and other arguments, do not", async (t) => {
  const r = rig(t);
  await enable(r);
  await until(() => r.seen.usage >= 1, 'the first tick');
  assert.equal(r.sinks.length, 1);
  await quiet();
  const before = r.seen.usage;
  r.advance(5 * 60 * 1000);
  r.sinks[0]('harnesses-changed', ['p1']);
  r.sinks[0]('project-plan-changed', [7]);
  r.sinks[0]('project-plan-changed', []);
  await quiet();
  assert.equal(r.seen.usage, before);
  r.sinks[0]('project-plan-changed', ['p1']);
  await until(() => r.seen.usage > before, 'a tick after the plan changed');
});

test('the engine is given the machine the app reads: its state carries the reading, and a busy one holds the second stage back', async (t) => {
  const r = rig(t, { machine: () => ({ load: 9, cpus: 4, freeMb: 8000 }) });
  await enable(r);
  await r.factory.start();
  await until(() => r.seen.usage >= 1, 'the first tick');
  r.factory.stop();
  const state = await r.ipc.invoke('get-factory-state', 'p1');
  assert.deepEqual(state.resources, { load: 9, cpus: 4, freeMb: 8000 });
  assert.equal(state.settings.concurrency, 3);
  assert.equal(state.settings.models.build, 'sonnet');
});

test('the quota gate and the status bar read the usage through one cache: Claude Code is asked once for the account', async (t) => {
  const asked = [];
  const readerPath = require.resolve(paths.file('src/main/claude-usage'));
  const real = require(readerPath);
  const stub = {
    ...real,
    readClaudeUsage: async (dir) => {
      asked.push(dir);
      return {
        limits: [
          { kind: 'session', percent: 5 },
          { kind: 'weekly_all', percent: 10 },
        ],
      };
    },
  };
  const ids = ['src/main/usage-cache', 'src/main/app/factory-wiring'].map((id) => require.resolve(paths.file(id)));
  const kept = [readerPath, ...ids].map((id) => [id, require.cache[id]]);
  t.after(() => {
    for (const [id, module] of kept) {
      if (module === undefined) delete require.cache[id];
      else require.cache[id] = module;
    }
  });
  require.cache[readerPath] = { ...require.cache[readerPath], exports: stub };
  for (const id of ids) delete require.cache[id];
  const { claudeUsage } = require(ids[0]);
  require(paths.file('src/main/usage-source')).connectUsageSource({ getSetting: () => null, env: {}, version: '1', log: { info() {} } });
  const fresh = require(ids[1]);
  const r = rig(t);
  const factory = fresh.createFactory(fakeIpc().ipcMain, r.deps);
  assert.equal((await r.ipc.invoke('save-factory-settings', 'p1', SETTINGS)).ok, true);
  await r.ipc.invoke('factory-action', 'p1', { op: 'consent', what: 'enable' });
  const bar = await claudeUsage.transformed('/home/me/.claude-work');
  assert.equal(bar.session, 5);
  assert.equal(asked.length, 1);
  factory.start();
  let quota = null;
  for (const end = performance.now() + 60_000; quota === null && performance.now() < end;) {
    await new Promise((resolve) => setTimeout(resolve, 5));
    quota = (await r.ipc.invoke('get-factory-state', 'p1')).quota;
  }
  factory.stop();
  assert.equal(quota?.sessionPercent, 5, 'the quota gate read the usage');
  assert.equal(asked.length, 1, 'what the status bar had asked for');
});

test('start and stop go to the engine', (t) => {
  const r = rig(t);
  assert.doesNotThrow(() => {
    r.factory.start();
    r.factory.stop();
    r.factory.stop();
  });
});

test("createFactory is the same, over the app's own git, gh, usage and shell", (t) => {
  const r = rig(t);
  const ipc = fakeIpc();
  const factory = createFactory(ipc.ipcMain, r.deps);
  assert.equal(ipc.handlers.size, 8);
  factory.start();
  factory.stop();
});

test('Ask the factory runs one judge call through the shell and account of the project, and hands the proposal back', async (t) => {
  const answer = { answer: 'One job needs you.', proposal: { label: 'Stop everything', op: 'stop-all' } };
  const r = rig(t, { runs: [answer] });
  await enable(r);
  const asked = await r.ipc.invoke('ask-factory', 'p1', 'what is going on?');
  assert.deepEqual(asked, {
    answer: 'One job needs you.',
    proposal: { label: 'Stop everything', action: { op: 'stop-all' }, description: 'Stop the jobs that are running: their stages are killed, and the factory is paused. Jobs that wait for you, and queued ones, stay as they are.' },
  });
  const [run] = r.shell.filter((spec) => spec.binary !== 'sh');
  assert.equal(run.cwd, '/repo');
  assert.equal(run.binary, '/opt/bin/claude');
  assert.ok(run.args.includes('sonnet') && run.args.includes('low'));
  assert.equal(run.env.CLAUDE_CONFIG_DIR, '/home/me/.claude-work');
  assert.match(run.stdin, /"what is going on\?"/);
  assert.deepEqual(await r.ipc.invoke('ask-factory', 'nope', 'x'), { error: 'There is no such project.' });
});

test('work can be queued in a folder the project has, and in no other', async (t) => {
  const r = rig(t);
  await enable(r);
  assert.deepEqual(await r.ipc.invoke('factory-action', 'p1', { op: 'enqueue', keys: ['todo:t1'], folder: '/elsewhere' }), { error: "That folder is not one of the project's folders." });
  const queued = await r.ipc.invoke('factory-action', 'p1', { op: 'enqueue', keys: ['todo:t1'], folder: '/second' });
  assert.equal(queued.ok, true);
  assert.equal(jobsOf(r)[0].folder, '/second');
  r.deps.projects.projectGitFolders = () => {
    throw new Error('no folders');
  };
  assert.deepEqual(await r.ipc.invoke('factory-action', 'p1', { op: 'enqueue', keys: ['todo:t1'], folder: '/second' }), { error: "That folder is not one of the project's folders." });
  r.factory.stop();
  await quiet();
});

test('Ask the factory runs claude by name when none was found on the computer', async (t) => {
  const r = rig(t, { noClaude: true, runs: [{ answer: 'Fine.', proposal: null }] });
  await enable(r);
  assert.deepEqual(await r.ipc.invoke('ask-factory', 'p1', 'how is it?'), { answer: 'Fine.', proposal: null });
  assert.equal(r.shell.filter((spec) => spec.binary !== 'sh')[0].binary, 'claude');
});

const CODEX_ON = { providers: { intake: 'codex' }, providerModels: { intake: 'gpt-x' } };
const USAGE = { rate_limit: { primary_window: { used_percent: 10, limit_window_seconds: 5 * 3600 }, secondary_window: null } };

test("a stage given to Codex runs codex through the shell, its run is on the job, and Codex's own usage paces it", async (t) => {
  const r = rig(t, { codex: process.execPath, codexRuns: [OUTPUTS.intake], runs: Object.values(OUTPUTS).slice(1), codexUsage: USAGE });
  await enable(r, { ...SETTINGS, ...CODEX_ON });
  const state = async () => r.ipc.invoke('get-factory-state', 'p1');
  await untilAsync(async () => (await state()).providers?.codex.supported === true, 'the probe of Codex');
  assert.deepEqual(await r.ipc.invoke('factory-action', 'p1', { op: 'provider-consent', provider: 'codex', on: true }), { ok: true });
  await r.ipc.invoke('factory-action', 'p1', { op: 'enqueue', keys: ['todo:t1'] });
  await until(() => jobsOf(r).some((one) => one.stage === 'pr-ready'), 'pr-ready');
  const [job] = jobsOf(r);
  const [codex] = r.shell.filter((spec) => spec.cli === 'codex');
  assert.equal(codex.binary, process.execPath);
  assert.deepEqual(codex.args.slice(0, 5), ['exec', '--json', '--ignore-user-config', '-m', 'gpt-x']);
  assert.ok(codex.args.includes('permissions.judge.network.enabled=false'));
  assert.match(codex.stdin, /You are the intake step/);
  assert.equal(fs.readFileSync(path.join(r.dataDir, 'factory', 'jobs', 'p1', job.id, 'schemas', 'intake.json'), 'utf8').startsWith('{'), true);
  assert.deepEqual(
    job.runs.slice(0, 2).map((run) => [run.stage, run.provider, run.model]),
    [
      ['intake', 'codex', 'gpt-x'],
      ['spec', 'claude', 'opus'],
    ],
  );
  assert.equal(r.seen.codexUsage >= 1, true);
  assert.equal((await state()).providerQuota.codex.sessionPercent, 10);
  // Codex reports tokens and no dollars: the run says its cost is not measured, with the tokens, and the Claude Code run beside it does not.
  const [intake, spec] = job.runs;
  assert.deepEqual([intake.costUsd, intake.costNotMeasured, intake.tokens], [0, true, { input: 100, output: 20 }]);
  assert.equal('costNotMeasured' in spec, false);
});

test("a codex that is no longer where it was found is run by name, through the user's own shell", async (t) => {
  const r = rig(t, { codex: process.execPath, codexRuns: [OUTPUTS.intake, OUTPUTS.intake], runs: Object.values(OUTPUTS).slice(1), codexUsage: USAGE });
  await enable(r, { ...SETTINGS, ...CODEX_ON });
  const state = async () => r.ipc.invoke('get-factory-state', 'p1');
  await untilAsync(async () => (await state()).providers?.codex.supported === true, 'the probe of Codex');
  await r.ipc.invoke('factory-action', 'p1', { op: 'provider-consent', provider: 'codex', on: true });
  r.io.findBinary = () => null;
  await r.ipc.invoke('factory-action', 'p1', { op: 'enqueue', keys: ['todo:t1'] });
  await until(() => r.shell.some((spec) => spec.cli === 'codex'), 'a run of codex');
  assert.equal(r.shell.find((spec) => spec.cli === 'codex').binary, 'codex');
});

test("Codex where it cannot run stages is not given the project's code, and a stage left on it by the settings fails in plain words", async (t) => {
  const r = rig(t, { platform: 'linux', codex: process.execPath, codexAuth: 'apikey' });
  await enable(r, SETTINGS);
  const state = async () => r.ipc.invoke('get-factory-state', 'p1');
  await untilAsync(async () => (await state()).providers?.codex.available === true, 'the probe of Codex');
  const { codex } = (await state()).providers;
  assert.deepEqual([codex.supported, codex.auth, codex.why], [false, 'apikey', 'Codex runs stages on macOS only for now: its sandbox is not tried elsewhere.']);
  assert.deepEqual(await r.ipc.invoke('factory-action', 'p1', { op: 'provider-consent', provider: 'codex', on: true }), { error: `Codex cannot run stages on this computer: ${codex.why}` });
  // A setting saved before the computer changed.
  r.store.saveSettings('p1', { ...r.store.settings('p1'), ...CODEX_ON, providerConsents: { codex: '2026-12-18T09:00:00.000Z' } });
  await r.ipc.invoke('factory-action', 'p1', { op: 'enqueue', keys: ['todo:t1'] });
  await until(() => stageOf(r) === 'needs-human', 'needs-human');
  assert.match(jobsOf(r)[0].error, /The intake stage failed: Codex cannot run stages on this computer: Codex runs stages on macOS only/);
  assert.equal(r.shell.filter((spec) => spec.cli === 'codex').length, 0);
  assert.equal(r.seen.codexUsage, 0, 'an API key has no usage to read');
});

test("the default folder, and the folders a job may work in, are the project's repositories: an attached folder that is no repository is left out", async (t) => {
  const r = rig(t, { exists: (file) => !file.startsWith('/notes/') });
  r.deps.projects.projectGitFolders = () => [{ path: '/notes' }, { path: '/repo' }, { path: '/second' }];
  await enable(r);
  await r.ipc.invoke('factory-action', 'p1', { op: 'enqueue', keys: ['todo:t1'] });
  assert.equal(jobsOf(r)[0].folder, '/repo', 'the first one that is a repository, not the first one');
  assert.deepEqual(await r.ipc.invoke('factory-action', 'p1', { op: 'enqueue', keys: ['todo:t1'], folder: '/notes' }), { error: "That folder is not one of the project's folders." });
  r.factory.stop();
  await quiet();
});

test('the merge queue the app hands over reaches the engine: what a stopped job sent is taken back', async (t) => {
  const asked = [];
  const engine = {
    status: async (folder) => {
      asked.push(folder);
      return { targetBranch: 'main', entries: [] };
    },
  };
  const r = rig(t, { queue: { engine, of: async () => null } });
  await enable(r);
  saveOther(r, '1', 'stopped');
  const [job] = r.store.listJobs('p1');
  r.store.saveJob({ ...job, recovery: { queued: { commit: 'a'.repeat(40), tests: 0 } } });
  r.advance(5 * 60 * 1000);
  r.sinks[0]('project-plan-changed', ['p1']);
  await until(() => r.store.getJob('p1', job.id).recovery.queued === undefined, 'the record is gone');
  assert.deepEqual(asked, ['/repo']);
});
