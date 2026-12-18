// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The software factory as main.ts builds it (src/main/app/factory-wiring.ts), on fakes of everything it reaches: the
// database is in memory, git, gh, the usage endpoint and the shell are scripted, and the engine, the stage runner and the
// job files are the real ones. A todo goes from the queue to a ready branch through the real stages.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');
const { fakeIpc, wrappers } = require('../testing/fake-ipc');
const { memoryDatabase } = require('../testing/memory-sqlite');
const { shellAnswer } = require('../testing/factory-shell');

const { buildFactory, createFactory, openSessionOf } = require(paths.file('src/main/app/factory-wiring'));
const { FactoryStore } = require(paths.file('src/main/factory/store'));

const SUMMARY = ['one'];
const OUTPUTS = {
  intake: { decision: 'ACCEPT', risk: 'low', surfaces: [], rescoped: false, summary: SUMMARY, scope: 'Do it.', why: 'Clear.', questions: [], dependsOn: [] },
  spec: { title: 'Do it', summary: SUMMARY, context: 'src/a.ts', requirements: ['It works'], acceptance: [{ criterion: 'Works', verify: 'npm test' }], outOfScope: [], assumptions: [], touches: ['src/a.ts'] },
  build: { status: 'READY', summary: SUMMARY, changes: ['src/a.ts'], acceptance: [{ criterion: 'Works', met: true, evidence: 'npm test passed' }], validation: ['npm test: passed'], log: 'Done.', blocked: '' },
  review: { verdict: 'PASS', summary: SUMMARY, findings: [], notes: [] },
  approve: { decision: 'APPROVE', summary: SUMMARY, why: 'Fine.', acceptance: [{ criterion: 'Works', met: true, how: 'ran it' }], forHuman: '', kind: 'none' },
};
const SHA = 'a'.repeat(40);
const BUILDER = 'builder-run-1';
const resultLine = (structured) => `${JSON.stringify({ type: 'result', is_error: false, structured_output: structured, total_cost_usd: 0.1, session_id: BUILDER, duration_ms: 5 })}\n`;
const codexEvents = (structured) => [
  { type: 'thread.started', thread_id: 'codex-thread-1' },
  { type: 'item.completed', item: { type: 'agent_message', text: JSON.stringify(structured) } },
  { type: 'turn.completed', usage: { input_tokens: 100, cached_input_tokens: 10, output_tokens: 20, reasoning_output_tokens: 5 } },
].map((event) => `${JSON.stringify(event)}\n`).join('');
const FAILED = { code: 1, stdout: '', stderr: 'boom\n', timedOut: false, cancelled: false };
const GITHUB = { host: 'github.com', owner: 'o', repo: 'r' };
const MERGED = { stdout: JSON.stringify({ number: 5, url: 'https://github.test/o/r/pull/5', state: 'MERGED', isDraft: false, headRefOid: SHA, baseRefName: 'main', mergeable: 'UNKNOWN' }), stderr: '', code: 0 };

/** Everything main.ts hands over and the world behind it, scripted; `over` replaces parts of either. */
function rig(t, over = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-factory-wiring-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const db = memoryDatabase();
  const seen = { emitted: [], warned: [], sent: [], launched: [], applied: [], shell: [], git: [], gh: [], usage: 0, codexUsage: 0, sinks: [] };
  const projects = [{ id: 'p1', name: 'Alpha' }, { id: 'p2', name: 'Beta' }];
  const runs = [...(over.runs ?? Object.values(OUTPUTS))];
  const deps = {
    dataDir, db, listProjects: () => projects, log: { warn: (...args) => seen.warned.push(args) },
    emit: (...event) => seen.emitted.push(event), addSink: (sink) => seen.sinks.push(sink), wrappers,
    projects: {
      planTools: () => ({
        read: () => ({ ok: true, phases: [], todos: [{ id: 't1', text: 'Add the thing', done: false, archivedAt: null }] }),
        applyOps: (...args) => { seen.applied.push(args); return over.applied ?? { ok: true, changed: true }; },
      }),
      projectGitFolders: () => [{ path: '/repo' }, { path: '/second' }],
      claudeAccountOf: () => '/home/me/.claude-work', envFilesFor: async () => ['/repo/.axiboard.env'], launchContext: () => null,
    },
    claudeAccounts: { ids: () => ['default', '/home/me/.claude-work'], has: () => true, configDir: () => '/home/me/.claude-work' },
    notifications: { send: (...args) => { seen.sent.push(args); return over.send ?? { id: 1 }; } },
    sessionLauncher: { launch: async (spec) => { seen.launched.push(spec); return over.launch ?? { sessionId: spec.sessionId }; } },
    shell: {
      resolveShell: () => ({ path: '/bin/bash' }), isWslShell: () => false, claudeAccountPrefix: () => 'export CLAUDE_CONFIG_DIR=x; ',
      effectiveShellProfileId: () => 'bash',
    },
    cleanPtyEnv: { PATH: '/usr/bin' }, isTokenVar: () => false,
  };
  let clock = Date.UTC(2026, 11, 18, 10, 0, 0);
  const io = {
    git: async (args, cwd) => {
      seen.git.push([args, cwd]);
      const [command] = args;
      // A job's branch is never in the base branch here: a ready job waits for the person.
      if (command === 'merge-base') return { code: 1, stdout: '', stderr: '' };
      if (command === 'log') return { code: 0, stdout: 'feat(thing): add the thing\0', stderr: '' };
      // The branch of a job does not exist in the repository until its worktree is added.
      if (command === 'rev-parse' && cwd === '/repo' && String(args[3]).startsWith('refs/heads/job/')) return { code: 1, stdout: '', stderr: '' };
      if (command === 'rev-parse') return { code: 0, stdout: `${SHA}\n`, stderr: '' };
      if (command === 'show') return { code: 128, stdout: '', stderr: 'fatal: no package.json' };
      return { code: 0, stdout: command === 'diff' ? 'DIFF' : '', stderr: '' };
    },
    gh: async (args) => { seen.gh.push(args); return over.gh ? over.gh(args) : { stdout: '', stderr: '', code: 0 }; },
    targetFor: async () => (over.target ? { target: over.target } : { failure: { error: 'no github remote', code: 'no-github-remote' } }),
    repoArg: (target) => `${target.owner}/${target.repo}`,
    fetchUsage: async () => { seen.usage += 1; return { five_hour: { utilization: 5 }, seven_day: { utilization: 10 } }; },
    runShell: async (spec) => {
      seen.shell.push(spec);
      if (spec.binary === 'sh') return shellAnswer(spec, { stdout: 'checks ok\n' });
      if (spec.cli === 'codex') {
        const text = codexEvents(over.codexRuns.shift());
        spec.onStdout?.(text);
        return { code: 0, stdout: text, stderr: '', timedOut: false, cancelled: false };
      }
      const next = runs.shift();
      if (next === 'fail') return FAILED;
      const line = resultLine(next);
      spec.onStdout?.(line);
      return { code: 0, stdout: line, stderr: '', timedOut: false, cancelled: false };
    },
    findBinary: (name) => ({ claude: over.noClaude ? null : '/opt/bin/claude', codex: over.codex ?? null })[name] ?? null,
    fetchCodexUsage: async () => { seen.codexUsage += 1; return over.codexUsage ?? null; },
    codexAuthMode: () => over.codexAuth ?? 'chatgpt',
    codexHome: () => '/home/me/.codex',
    platform: over.platform ?? 'darwin',
    env: { PATH: '/usr/bin' }, home: '/home/me', now: () => new Date(clock), newId: () => 'session-new',
    machine: over.machine ?? (() => ({ load: 0.5, cpus: 4, freeMb: 8000 })),
  };
  const ipc = fakeIpc();
  const factory = buildFactory(ipc.ipcMain, deps, io);
  return { ...seen, seen, dataDir, db, deps, io, ipc, factory, projects, advance: (ms) => { clock += ms; }, store: new FactoryStore(db) };
}

/** Waits until `done()` holds, giving the engine's async steps room to run. */
async function until(done, what) {
  for (let i = 0; i < 3000; i += 1) {
    if (done()) return;
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
  assert.fail(`never reached: ${what}`);
}

/** `until` for a condition that has to ask. */
async function untilAsync(done, what) {
  for (let i = 0; i < 3000; i += 1) {
    if (await done()) return;
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
  assert.fail(`never reached: ${what}`);
}

const quiet = () => new Promise((resolve) => setTimeout(resolve, 30));
const SETTINGS = { defaultFolder: '/repo', folders: { '/repo': { checkCommand: 'npm test', setupCommand: 'npm ci' } } };

/** Enables project p1 for /repo, as the Factory tab does. */
async function enable(r, patch = SETTINGS) {
  assert.equal((await r.ipc.invoke('save-factory-settings', 'p1', patch)).ok, true);
  assert.deepEqual(await r.ipc.invoke('factory-action', 'p1', { op: 'consent', what: 'enable' }), { ok: true });
}

/** What the n-th `claude` run was told. */
const claudePrompt = (r, n) => r.shell.filter((spec) => spec.binary !== 'sh')[n].stdin;

const jobsOf = (r) => r.store.listJobs('p1');
const stageOf = (r) => jobsOf(r)[0]?.stage;

/** A job of another item, in the stage given, saved as the engine would have. */
function saveOther(r, id, stage) {
  const item = { key: `todo:${id}`, source: 'todo', id, title: `Other ${id}`, body: 'x', provenance: { trusted: true } };
  r.store.saveJob({
    id: `00${id}-other`, projectId: 'p1', seq: Number(id), item, folder: '/repo', stage, level: 'pr', round: 1, roundLimit: 3, surfaces: [], reviewers: {}, reviews: {},
    baseBranch: 'main', dependsOn: [], costUsd: 0, createdAt: '2026-12-18T09:00:00.000Z', updatedAt: '2026-12-18T09:00:00.000Z',
  });
}

/** A job whose pull request is open, saved as the engine would have. */
function savePrReady(r) {
  const item = { key: 'todo:t1', source: 'todo', id: 't1', title: 'Add the thing', body: 'Add the thing', provenance: { trusted: true } };
  r.store.saveJob({
    id: '001-add', projectId: 'p1', seq: 1, item, folder: '/repo', stage: 'pr-ready', level: 'pr', round: 1, roundLimit: 3, surfaces: [], reviewers: {}, reviews: {},
    baseBranch: 'main', pr: { number: 5, url: 'https://github.test/o/r/pull/5' }, dependsOn: [], costUsd: 0,
    createdAt: '2026-12-18T09:00:00.000Z', updatedAt: '2026-12-18T09:00:00.000Z',
  });
}

test('the eight channels of the tab are registered, and the engine answers them', async (t) => {
  const r = rig(t);
  assert.deepEqual([...r.ipc.handlers.keys()].sort(), ['ask-factory', 'factory-action', 'factory-models', 'factory-preflight', 'get-factory-state', 'get-factory-work-items', 'read-factory-job-file', 'save-factory-settings']);
  const state = await r.ipc.invoke('get-factory-state', 'p1');
  assert.equal(state.projectId, 'p1');
  assert.equal(state.settings.enabled, false);
  assert.deepEqual(await r.ipc.invoke('get-factory-state', 'nope'), { error: 'There is no such project.' });
  assert.deepEqual((await r.ipc.invoke('get-factory-work-items', 'p1', 'todo')).map((item) => item.key), ['todo:t1']);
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
  assert.deepEqual(r.git.find(([args]) => args[0] === 'worktree'), [['worktree', 'add', '-b', `job/${job.id}`, worktree, 'main'], '/repo']);
  assert.equal(r.git.find(([args]) => args[0] === 'diff' && args[1] === 'main...HEAD')?.[1], worktree);
  const claude = r.shell.filter((spec) => spec.binary === '/opt/bin/claude');
  assert.equal(claude.length, 5);
  assert.equal(claude[0].cwd, '/repo');
  assert.equal(claude[1].cwd, worktree);
  assert.equal(claude[0].launch.shell, '/bin/bash');
  assert.deepEqual(claude[0].launch.envFiles, ['/repo/.axiboard.env']);
  assert.equal(claude[0].launch.accountPrefix, 'export CLAUDE_CONFIG_DIR=x; ');
  assert.equal(claude[0].env.CLAUDE_CONFIG_DIR, '/home/me/.claude-work');
  assert.deepEqual(r.shell.filter((spec) => spec.binary === 'sh').map((spec) => [spec.args[1].replace(/echo (axiboard-output-[0-9a-f-]+); echo \1 >&2; /, ''), spec.cwd]), [['npm ci', worktree], ['npm test', worktree]]);
  assert.match(fs.readFileSync(path.join(r.dataDir, 'factory', 'jobs', 'p1', job.id, 'intake.log'), 'utf8'), /"type":"result"/);
  assert.ok(r.seen.usage >= 1);
  assert.deepEqual(r.emitted.at(-1), ['factory-changed', 'p1']);
  assert.deepEqual(r.sent.at(-1), [BUILDER, { kind: 'agent', title: 'Factory: Alpha', body: `Branch ready: ${job.item.title}` }]);
});

test('with no claude found on the computer a stage still runs it by name, through the user\'s own shell', async (t) => {
  const r = rig(t, { noClaude: true, runs: ['fail'] });
  await enable(r);
  await r.ipc.invoke('factory-action', 'p1', { op: 'enqueue', keys: ['todo:t1'] });
  await until(() => r.shell.length > 0, 'a run');
  assert.equal(r.shell[0].binary, 'claude');
});

test('the builder session of a job opens as a session of its own; the launcher\'s refusal is the answer', async (t) => {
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
  assert.deepEqual(r.warned.find(([tag]) => tag === '[factory] notification'), ['[factory] notification', 'Notifications from agents are turned off.']);
});

test('a project removed while its job runs is named by its id in the notification', async (t) => {
  const r = rig(t);
  await enable(r);
  r.io.runShell = async () => { r.projects.length = 0; return FAILED; };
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
  r.deps.projects.projectGitFolders = () => { throw new Error('Project not found'); };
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

test('a change of a project\'s plan wakes the engine; other events, and other arguments, do not', async (t) => {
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

test('the quota gate and the status bar read the usage through one cache: the endpoint is asked once for the account', async (t) => {
  const asked = [];
  const authPath = require.resolve(paths.file('src/main/claude-auth'));
  const real = require(authPath);
  const stub = { ...real, fetchUsage: async (dir) => { asked.push(dir ?? null); return { five_hour: { utilization: 5, resets_at: null }, seven_day: { utilization: 10, resets_at: null } }; } };
  const ids = ['src/main/usage-cache', 'src/main/app/factory-wiring'].map((id) => require.resolve(paths.file(id)));
  const kept = [authPath, ...ids].map((id) => [id, require.cache[id]]);
  t.after(() => { for (const [id, module] of kept) { if (module === undefined) delete require.cache[id]; else require.cache[id] = module; } });
  require.cache[authPath] = { ...require.cache[authPath], exports: stub };
  for (const id of ids) delete require.cache[id];
  const { claudeUsage } = require(ids[0]);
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
  for (let i = 0; i < 500 && quota === null; i += 1) {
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

test('createFactory is the same, over the app\'s own git, gh, usage and shell', (t) => {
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
  assert.deepEqual(await r.ipc.invoke('factory-action', 'p1', { op: 'enqueue', keys: ['todo:t1'], folder: '/elsewhere' }), { error: 'That folder is not one of the project\'s folders.' });
  const queued = await r.ipc.invoke('factory-action', 'p1', { op: 'enqueue', keys: ['todo:t1'], folder: '/second' });
  assert.equal(queued.ok, true);
  assert.equal(jobsOf(r)[0].folder, '/second');
  r.deps.projects.projectGitFolders = () => { throw new Error('no folders'); };
  assert.deepEqual(await r.ipc.invoke('factory-action', 'p1', { op: 'enqueue', keys: ['todo:t1'], folder: '/second' }), { error: 'That folder is not one of the project\'s folders.' });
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

test('a stage given to Codex runs codex through the shell, its run is on the job, and Codex\'s own usage paces it', async (t) => {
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
  assert.deepEqual(job.runs.slice(0, 2).map((run) => [run.stage, run.provider, run.model]), [['intake', 'codex', 'gpt-x'], ['spec', 'claude', 'opus']]);
  assert.equal(r.seen.codexUsage >= 1, true);
  assert.equal((await state()).providerQuota.codex.sessionPercent, 10);
});

test('a codex that is no longer where it was found is run by name, through the user\'s own shell', async (t) => {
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

test('Codex where it cannot run stages is not given the project\'s code, and a stage left on it by the settings fails in plain words', async (t) => {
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
