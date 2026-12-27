// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The activity put together from what main.ts has (src/main/app/activity-wiring.ts)
// and what a paired phone may ask of it (src/main/remote-activity.ts).
const { test, beforeEach, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { fakeIpc, wrappers } = require('../testing/fake-ipc');
const { at, call, commit } = require('../testing/activity-rig');
const { memoryDatabase } = require('../testing/memory-sqlite');
const paths = require('../testing/paths');

const { createActivity } = require(paths.file('src/main/app/activity-wiring'));
const { FactoryStore } = require(paths.file('src/main/factory/store'));
const { createJobFiles } = require(paths.file('src/main/factory/job-files'));
const { sessionFiled } = require(paths.file('src/main/project-hooks'));
const { continuations } = require(paths.file('src/main/handoff/continuations'));
const { createRemoteApi } = require(paths.file('src/main/remote-api'));

let dir;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'activity-wiring-'));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
  mock.timers.reset();
});

function rig({ plan = { phases: [], todos: [] }, dialog = {}, window = {}, counted = { done: true } } = {}) {
  const app = path.join(dir, 'app');
  const docs = path.join(dir, 'docs');
  fs.mkdirSync(app, { recursive: true });
  const database = memoryDatabase();
  const meta = new Map();
  const cached = new Map();
  const log = { emitted: [], launches: [], actions: [], again: [], dialogs: [], planReads: [], places: [], jobs: [] };
  const sinks = [];
  const db = {
    database,
    DATA_DIR: dir,
    getSetting: () => null,
    setSetting() {},
    listProjects: () => [{ id: 'p1', root: app }],
    getAllMeta: () => meta,
    getMeta: (id) => meta.get(id) ?? null,
    getCachedSessionInfo: (id) => cached.get(id) ?? null,
    getProject: (id) => (id === 'p1' ? { id, name: 'Demo app', root: app } : null),
    listProjectFolders: () => [{ path: docs }],
  };
  const ipc = fakeIpc();
  const parts = createActivity(ipc.ipcMain, {
    db,
    projects: {
      onProjectCreated: (hear) => {
        log.created = hear;
      },
      planTools: () => ({
        read: (id) => {
          log.planReads.push(id);
          return plan;
        },
      }),
      resolveScheduleLaunch: () => ({ schedule: { id: 'weekly', prompt: '/review-sessions' }, target: { projectPath: app, projectId: 'p1' }, runtime: 'claude' }),
      recordScheduleRun: () => true,
      resolveScheduleContext: (place) => {
        log.places.push(place);
        return { target: { projectPath: app } };
      },
    },
    indexer: {
      activity: (scope) => {
        log.again.push(scope);
      },
      maintain: async (job) => {
        log.jobs.push(job);
        return counted;
      },
    },
    launcher: {
      launch: async (request) => {
        log.launches.push(request);
        return { sessionId: 'review-1' };
      },
    },
    settingsFor: () => ({ agentSessions: true }),
    transcripts: {
      action: async (...args) => {
        log.actions.push(args);
        return { input: 'in', output: 'out' };
      },
    },
    wrappers,
    dialog: {
      showSaveDialog: async (win, options) => {
        log.dialogs.push([win, options]);
        return { canceled: false, filePath: path.join(dir, 'out.md'), ...dialog };
      },
    },
    windowOf: (sender) => (window.none ? null : { sender }),
    downloads: () => path.join(dir, 'Downloads'),
    emit: (...args) => {
      log.emitted.push(args);
    },
    addSink: (sink) => {
      sinks.push(sink);
    },
    appVersion: '3.2.1',
  });
  return { ...ipc, parts, db, log, sinks, meta, cached, app, docs, database };
}

test("what the Activity tab asks is registered, and the sources of the sessions' tools are given", () => {
  const { handlers, parts } = rig();
  assert.deepEqual([...handlers.keys()].sort(), [
    'download-history',
    'get-activity',
    'get-activity-memory',
    'get-activity-settings',
    'get-handoffs',
    'get-session-pull-requests',
    'link-pull-request',
    'plan-handoff',
    'restore-memory',
    'review-activity',
    'save-activity-setting',
    'search-activity',
    'start-memory-update',
    'unlink-pull-request',
    'write-handoff',
  ]);
  assert.equal(typeof parts.onRead, 'function');
  assert.equal(typeof parts.readText, 'function');
  assert.equal(parts.service.constructor.name, 'ActivityService');
});

test('a project is its own folder and the attached ones, and the pages hear of what changed', async () => {
  const { invoke, log, parts, app } = rig();
  commit(parts.service.store, { sessionId: 's1', projectPath: app }, [call('a', at(1), 'Bash', 'ls')]);
  assert.deepEqual(await invoke('save-activity-setting', 'p1', 'cost', false), { index: true, cost: false, output: true, view: true, review: true, memory: false });
  assert.deepEqual(log.emitted, [['activity-changed', 'p1']]);
  assert.deepEqual(await invoke('get-activity-settings', 'nope'), { error: 'There is no such project.' });
  await invoke('save-activity-setting', 'p1', 'index', false);
  await invoke('save-activity-setting', 'p1', 'index', true);
  assert.deepEqual(log.again, ['all']);
});

test('what the Overview shows is counted by the indexing worker, and what it could not count is an error that says why', async () => {
  const ask = { sessionIds: ['s1'], since: at(1), firstWeek: at(1), cost: true, review: true, output: true };
  const { parts, log } = rig({ counted: { counted: { totals: 'all' } } });
  assert.deepEqual(await parts.service.count(ask), { totals: 'all' });
  assert.deepEqual(log.jobs, [{ kind: 'count-activity', ...ask }]);
  await assert.rejects(rig({ counted: { error: 'Indexer closed' } }).parts.service.count(ask), { message: 'Indexer closed' });
  await assert.rejects(rig().parts.service.count(ask), { message: 'The activity was not counted.' });
});

test("a review is started where the project's sessions start, with the id of a short random one", async () => {
  const { invoke, log, parts, app } = rig();
  commit(parts.service.store, { sessionId: 's1', projectPath: app }, [call('a', at(1), 'Bash', 'ls')]);
  assert.deepEqual(await invoke('review-activity', 'p1'), { sessionId: 'review-1' });
  assert.deepEqual(log.places, [{ projectId: 'p1', trackId: null }]);
  assert.equal(log.launches.length, 1);
  assert.equal(log.launches[0].projectPath, app);
  const [saved] = parts.service.store.reviews('p1');
  assert.match(saved.id, /^[0-9a-f]{8}$/);
  assert.ok(log.launches[0].initialPrompt.includes(`(review ${saved.id})`));
});

test('a review the user scheduled is prepared when it starts, and the pages hear of it', () => {
  const { log, parts, app } = rig();
  commit(parts.service.store, { sessionId: 's1', projectPath: app }, [call('a', at(1), 'Bash', 'ls')]);
  const { schedule } = parts.scheduling.resolveScheduleLaunch('weekly');
  assert.equal(parts.scheduling.recordScheduleRun('weekly', 'review-2'), true);
  const [saved] = parts.service.store.reviews('p1');
  assert.equal(saved.sessionId, 'review-2');
  assert.ok(schedule.prompt.includes(`(review ${saved.id})`));
  assert.deepEqual(log.emitted, [['activity-changed', 'p1']]);
});

test('the todos of a review are read from the plan, and none when the plan cannot be read', async () => {
  const todos = [{ id: 't', text: 'Do it (review r1)', done: false }];
  const good = rig({ plan: { phases: [], todos } });
  good.parts.service.store.addReview({ id: 'r1', projectId: 'p1', sessionId: 'rv', at: at(1), scope: { sessionIds: [], until: at(1) } });
  assert.deepEqual((await good.invoke('get-activity', 'p1')).reviews[0].todos, [{ id: 't', text: 'Do it', done: false }]);
  const bad = rig({ plan: { error: 'no plan' } });
  bad.parts.service.store.addReview({ id: 'r1', projectId: 'p1', sessionId: 'rv', at: at(1), scope: { sessionIds: [], until: at(1) } });
  assert.deepEqual((await bad.invoke('get-activity', 'p1')).reviews[0].todos, []);
});

test('the reading of the past: how much is left is told only when it is a lot, and the pages are told no more than every three seconds', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const { invoke, parts, log } = rig();
  const progress = async () => (await invoke('get-activity', 'p1')).progress;
  assert.equal(await progress(), null);
  parts.onRead({ read: 5, left: 30 });
  assert.deepEqual(await progress(), { done: 5, total: 35 });
  assert.deepEqual(log.emitted, [['activity-changed', null]]);
  parts.onRead({ read: 10, left: 20 });
  parts.onRead({ read: 10, left: 10 });
  assert.equal(await progress(), null);
  assert.equal(log.emitted.length, 1);
  mock.timers.tick(3000);
  assert.equal(log.emitted.length, 2);
  parts.onRead({ read: 0, left: 0 });
  mock.timers.tick(3000);
  assert.equal(log.emitted.length, 2);
  parts.onRead({ read: 1, left: 0 });
  assert.equal(log.emitted.length, 3);
  mock.timers.tick(3000);
  assert.equal(log.emitted.length, 3);
});

test('a session that was given its real id keeps the review it started', () => {
  const { parts, sinks } = rig();
  parts.service.store.addReview({ id: 'r1', projectId: 'p1', sessionId: 'temporary', at: at(1), scope: { sessionIds: ['a'], until: at(1) } });
  const sink = (channel, args) => {
    for (const hear of sinks) hear(channel, args);
  };
  sink('something-else', ['temporary', 'real']);
  assert.deepEqual(parts.service.store.reviewed('real'), []);
  sink('session-detected', ['temporary', 'real']);
  assert.deepEqual(parts.service.store.reviewed('real'), ['a']);
});

/** An old session of the project, in the cache of the transcripts. */
function withOld(made) {
  made.cached.set('old', { sessionId: 'old', projectPath: made.app, summary: 'Deploy with token=abc123' });
  const tell = (channel, ...args) => {
    for (const hear of made.sinks) hear(channel, args);
  };
  return { ...made, tell, store: made.parts.service.store, told: () => made.log.emitted.filter(([channel]) => channel === 'handoffs-changed').length };
}

test('a session started to continue another is linked to it, with its project and its masked title', () => {
  const { store, told } = withOld(rig());
  continuations.started('new', { continueFrom: 'old' });
  const [{ at: kept, ...row }] = store.handoffs();
  assert.deepEqual({ ...row }, { sessionId: 'new', fromSessionId: 'old', projectId: 'p1', title: 'Deploy with token=***' });
  assert.ok(Date.parse(kept) > 0);
  assert.equal(told(), 1);
});

test("nothing is linked for a session that is not known, for itself, or for a plain start; a fork takes its source's links", () => {
  const { store, told } = withOld(rig());
  for (const options of [{ continueFrom: 'gone' }, { continueFrom: 'old-self' }, { continueFrom: 7 }, { forkFrom: 'old' }, {}, undefined]) continuations.started('old-self', options);
  assert.deepEqual(store.handoffs(), []);
  assert.equal(told(), 0);
  continuations.started('new', { continueFrom: 'old' });
  continuations.started('fork', { forkFrom: 'new' });
  assert.deepEqual(store.continuedFrom('fork'), ['old']);
  assert.equal(told(), 2);
});

test('a link follows the new session and the old one when they take another id', () => {
  const { store, tell, told } = withOld(rig());
  continuations.started('temporary', { continueFrom: 'old' });
  tell('session-detected', 'temporary', 'real');
  assert.deepEqual(store.continuedFrom('real'), ['old']);
  tell('session-forked', 'old', 'old-2');
  assert.deepEqual(store.continuedFrom('real'), ['old', 'old-2']);
  assert.equal(told(), 3);
  tell('session-forked', 'nobody', 'somebody');
  tell('something-else', 'real', 'x');
  assert.equal(told(), 3);
});

test('an action is read again from its transcript, by the rules of the CLI that wrote it, also when the app no longer lists the session', async () => {
  const { parts, log } = rig();
  assert.deepEqual(await parts.readText({ path: '/t/s1.jsonl', cli: 'codex', callId: 'c1', sessionId: 's1' }), { input: 'in', output: 'out' });
  assert.deepEqual(log.actions, [
    [
      { sessionId: 's1', runtime: 'codex' },
      { path: '/t/s1.jsonl', callId: 'c1' },
    ],
  ]);
});

async function download(made, sections = ['prd', 'prompts', 'sessions']) {
  const answer = await made.handlers.get('download-history')({ sender: { id: 4 } }, 'p1', { sections });
  return { answer, text: answer.saved ? fs.readFileSync(answer.saved, 'utf8') : '' };
}

test('the dialog says where the history goes, in the window that asked', async () => {
  const made = rig();
  const { answer } = await download(made);
  assert.equal(answer.saved, path.join(dir, 'out.md'));
  const [[win, options]] = made.log.dialogs;
  assert.deepEqual(win, { sender: { id: 4 } });
  assert.equal(options.title, 'Download the history');
  assert.equal(options.defaultPath, path.join(dir, 'Downloads', `Demo-app-history-${new Date().toISOString().slice(0, 10)}.md`));
  assert.deepEqual(options.filters, [{ name: 'Markdown', extensions: ['md'] }]);
  assert.deepEqual(options.properties, ['createDirectory', 'showOverwriteConfirmation']);
});

test('no window, a dialog closed or no file chosen is a history not saved', async () => {
  assert.deepEqual((await download(rig({ window: { none: true } }))).answer, { canceled: true });
  assert.deepEqual((await download(rig({ dialog: { canceled: true } }))).answer, { canceled: true });
  assert.deepEqual((await download(rig({ dialog: { filePath: '' } }))).answer, { canceled: true });
  assert.deepEqual((await download(rig({ dialog: { filePath: undefined } }))).answer, { canceled: true });
});

test("the history tells the brief of the project's folder, its plan and who started each session", async () => {
  const made = rig({ plan: { phases: [{ title: 'Phase 1: Start', done: false, items: [{ text: 'Ship', done: false }] }], todos: [{ text: 'Open todo', done: false }] } });
  fs.writeFileSync(path.join(made.app, 'CLAUDE.md'), 'The brief of the app');
  commit(made.parts.service.store, { sessionId: 's1', projectPath: made.app, title: 'One' }, [call('a', at(1, 10), 'Bash', 'ls')]);
  commit(made.parts.service.store, { sessionId: 's2', projectPath: made.docs, title: 'Two' }, [call('b', at(1, 11), 'Bash', 'ls')]);
  commit(made.parts.service.store, { sessionId: 's3', projectPath: made.app, title: 'Three' }, [call('c', at(1, 12), 'Bash', 'ls')]);
  commit(made.parts.service.store, { sessionId: 's4', projectPath: made.app, title: 'Four' }, [call('d', at(1, 13), 'Bash', 'ls')]);
  made.meta.set('s1', { scheduleId: 'sch', projectId: 'p1' });
  made.meta.set('s2', { launchedBy: 'another', projectId: 'p1' });
  commit(made.parts.service.store, { sessionId: 's5', projectPath: made.app, title: 'Five' }, [call('e', at(1, 14), 'Bash', 'ls')]);
  made.meta.set('s5', { launchedBy: 'client:c1', projectId: 'p1' });
  made.meta.set('s3', { projectId: 'p1' });
  commit(made.parts.service.store, { sessionId: 's6', projectPath: made.app, title: 'Six' }, [call('f', at(1, 15), 'Bash', 'ls')]);
  made.meta.set('s6', { launchedBy: 'user:phone', projectId: 'p1' });
  made.cached.set('s3', { headTexts: JSON.stringify(['Fix the build with AKIA' + 'IOSFODNN7EXAMPLE']), firstPrompt: 'ignored' });
  made.cached.set('s4', { firstPrompt: 'Only the prompt' });
  const { text } = await download(made);
  assert.match(text, /### Context\n\nThe brief of the app/);
  assert.match(text, /#### R1\. Start — open\n\n- \[ ] \*\*R1\.1\*\* Ship/);
  assert.match(text, /### Backlog\n\n- Open todo/);
  assert.match(text, /· Claude Code · One\n\n- Started by a schedule/);
  assert.match(text, /· Two\n\n- Started by another session/);
  assert.match(text, /· Three\n\n- Started by you/);
  assert.match(text, /· Five\n\n- Started by an app outside Axiboard/);
  assert.match(text, /· Six\n\n- Started by you, from the phone/);
  assert.match(text, /> Fix the build with \*\*\*/);
  assert.match(text, /> Only the prompt/);
  assert.ok(!text.includes('IOSFODNN7'));
  assert.ok(made.log.planReads.includes('p1'));
  assert.ok(text.includes('Axiboard 3.2.1'));
  assert.ok(text.includes(`- \`${made.app}\`\n- \`${made.docs}\``));
});

test('the history of a project whose plan cannot be read, or has no brief, still tells the rest', async () => {
  const made = rig({ plan: { error: 'unreadable' } });
  const { text } = await download(made, ['prd']);
  assert.match(text, /- Requirements: 0 of 0 done/);
  assert.ok(!text.includes('### Context'));
});

test("the specs of the factory's jobs are in the PRD, except those turned down or with no spec", async () => {
  const made = rig();
  const jobs = new FactoryStore(made.database);
  const files = createJobFiles(path.join(dir, 'factory', 'jobs'));
  const job = (seq, stage, extra = {}) => ({
    id: `00${seq}-job`,
    projectId: 'p1',
    seq,
    stage,
    item: { title: `Job ${seq}` },
    createdAt: at(1),
    updatedAt: at(1),
    ...extra,
  });
  jobs.saveJob(job(1, 'merged', { pr: { number: 4, url: 'https://example.com/pr/4' } }));
  jobs.saveJob(job(2, 'rejected'));
  jobs.saveJob(job(3, 'build'));
  jobs.saveJob(job(4, 'spec'));
  for (const seq of [1, 2, 3]) files.write('p1', `00${seq}-job`, 'spec.md', `# Spec ${seq}\nDetails ${seq}`);
  const { text } = await download(made, ['prd']);
  assert.match(text, /#### Job 1 — merged · https:\/\/example\.com\/pr\/4\n\n##### Spec 1\nDetails 1/);
  assert.match(text, /#### Job 3 — build\n\n##### Spec 3/);
  assert.ok(!text.includes('Job 2') && !text.includes('Job 4'));
});

// --- What a paired phone may ask ---

function remote() {
  const calls = [];
  const handlers = Object.fromEntries(
    ['get-activity', 'get-activity-settings', 'review-activity', 'save-activity-setting', 'search-activity'].map((channel) => [
      channel,
      {
        fn: (...args) => {
          calls.push([channel, ...args.slice(1)]);
          return { channel };
        },
      },
    ]),
  );
  return { api: createRemoteApi({ getHandler: (channel) => handlers[channel] }), calls };
}

test('a phone has the activity of a project, and its fields are checked', async () => {
  rig();
  const { api, calls } = remote();
  assert.ok(['get-activity', 'get-activity-settings', 'review-activity', 'save-activity-setting', 'search-activity'].every((method) => api.capabilities().includes(method)));
  assert.equal(api.forwardsEvent('activity-changed'), true);
  assert.deepEqual(await api.call('get-activity', ['p1']), { result: { channel: 'get-activity' } });
  assert.deepEqual(await api.call('get-activity', ['p1', { since: '2026-12-01T00:00:00Z' }]), { result: { channel: 'get-activity' } });
  assert.deepEqual(await api.call('search-activity', ['p1', { text: 'npm', tool: 'Bash', state: 'error', sessionId: 's1', agentType: 'Explore', since: '2026-12-01', until: '2026-12-02', after: 4, limit: 100 }]), { result: { channel: 'search-activity' } });
  assert.deepEqual(await api.call('get-activity-settings', ['p1']), { result: { channel: 'get-activity-settings' } });
  assert.deepEqual(await api.call('save-activity-setting', ['p1', 'cost', false]), { result: { channel: 'save-activity-setting' } });
  assert.deepEqual(await api.call('review-activity', ['p1']), { result: { channel: 'review-activity' } });
  assert.equal(calls.length, 6);
});

test('a phone is refused what is not well formed, and the history, which stays on the computer', async () => {
  rig();
  const { api, calls } = remote();
  const refused = async (method, params) => (await api.call(method, params)).error;
  assert.equal(await refused('get-activity', []), 'Wrong parameter 1 for get-activity');
  assert.equal(await refused('get-activity', ['p1', { since: 5 }]), 'Wrong parameter 2 for get-activity');
  assert.equal(await refused('search-activity', ['p1', { state: 'weird' }]), 'Wrong parameter 2 for search-activity');
  assert.equal(await refused('search-activity', ['p1', { limit: 201 }]), 'Wrong parameter 2 for search-activity');
  assert.equal(await refused('search-activity', ['p1', { after: 0 }]), 'Wrong parameter 2 for search-activity');
  assert.equal(await refused('search-activity', ['p1', { unknown: 1 }]), 'Wrong parameter 2 for search-activity');
  assert.equal(await refused('search-activity', ['p1', { agentType: 3 }]), 'Wrong parameter 2 for search-activity');
  assert.equal(await refused('save-activity-setting', ['p1', 'nope', true]), 'Wrong parameter 2 for save-activity-setting');
  assert.equal(await refused('save-activity-setting', ['p1', 'cost', 'yes']), 'Wrong parameter 3 for save-activity-setting');
  assert.equal(await refused('download-history', ['p1', {}]), 'Not available remotely: download-history');
  assert.deepEqual(calls, []);
});

test('the transcripts are looked at again when a project is made, and when a session is filed under one', () => {
  const { log } = rig();
  assert.deepEqual(log.again, []);
  log.created({ projectId: 'p2' });
  assert.deepEqual(log.again, ['all']);
  sessionFiled();
  assert.deepEqual(log.again, ['all', 'all']);
});
