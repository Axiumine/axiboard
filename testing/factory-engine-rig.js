// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A factory engine on fakes: the real store (in memory) and the real transitions, with a fake of every other dependency
// (stage runner, git, GitHub, gate, quota, preflight, files, clock). The tests drive it with tick() and read the store.
const fs = require('fs');
const os = require('os');
const path = require('path');
const paths = require('./paths');
const { memoryDatabase } = require('./memory-sqlite');

/** @type {typeof import('../src/common/unknown-values')} */
const { isRecord } = require(paths.file('src/common/unknown-values'));

/** @type {typeof import('../src/main/factory/store')} */
const { FactoryStore } = require(paths.file('src/main/factory/store'));
/** @type {import('./factory-rig').EngineModule} */
const { createFactoryEngine } = require(paths.file('src/main/factory/engine'));
/** @type {typeof import('../src/common/factory/settings')} */
const { defaultFactorySettings, defaultFolderSettings } = require(paths.file('src/common/factory/settings'));
/** @type {typeof import('../src/common/factory/stage-files')} */
const { specFile } = require(paths.file('src/common/factory/stage-files'));

/** @typedef {import('./factory-rig').Fn} Fn */
/** @typedef {import('./factory-rig').FactoryJob} FactoryJob */
/** @typedef {import('./factory-rig').MemoryFiles} MemoryFiles */
/** @returns {value is Fn} */
const isFn = (/** @type {unknown} */ value) => typeof value === 'function';

const P = 'p1';
const FOLDER = '/repo';
const HEAD = 'a'.repeat(40);

/** The normal answer of each stage runner call. @returns {import('./factory-rig').Stages} */
function stageDefaults(/** @type {number} */ spent, /** @type {MemoryFiles} */ files) {
  const summary = ['one'];
  return {
    intake: async () => ({
      outcome: { stage: 'intake', decision: 'ACCEPT' },
      output: { decision: 'ACCEPT', risk: 'medium', surfaces: [], rescoped: false, summary, scope: 's', why: 'w', questions: [], assumed: [], rest: [], dependsOn: [] },
      costUsd: spent,
    }),
    spec: async (/** @type {FactoryJob} */ job) => {
      const output = { title: 'Spec title', summary, context: '', requirements: [], acceptance: [], outOfScope: [], assumptions: [], touches: [] };
      files.write(job.projectId, job.id, 'spec.md', specFile(output, job.item));
      return { outcome: { stage: 'spec' }, output, costUsd: spent };
    },
    build: async (/** @type {FactoryJob} */ job, /** @type {{ sessionId?: string }} */ input) => ({
      outcome: { stage: 'build', status: 'READY' },
      output: { status: 'READY', summary, changes: [], acceptance: [], validation: [], log: '', blocked: '' },
      costUsd: spent,
      sessionId: input.sessionId,
    }),
    review: async () => ({ outcome: { stage: 'review', changes: [] }, outputs: { code: { verdict: 'PASS', summary, findings: [], notes: [] } }, costUsd: spent }),
    approve: async () => ({
      outcome: { stage: 'approve', decision: 'APPROVE' },
      output: { decision: 'APPROVE', summary, why: '', acceptance: [], forHuman: '', kind: 'none' },
      costUsd: spent,
    }),
    opinion: async () => ({ output: { move: 'person', why: 'A person must look.', guidance: '' }, costUsd: spent }),
  };
}

/** The answer of a stage with the lists the schema asks for (acceptance criteria, assumptions): a test that says nothing of them has none. */
async function withAcceptance(/** @type {unknown} */ answer) {
  /** @type {unknown} */
  const result = await answer;
  if (!isRecord(result) || !isRecord(result.output)) return result;
  return { ...result, output: { acceptance: [], questions: [], assumed: [], rest: [], ...result.output } };
}

/** @returns {MemoryFiles} */
function memoryFiles(/** @type {Map<string, string>} */ store) {
  const key = (/** @type {string} */ p, /** @type {string} */ j, /** @type {string} */ n) => `${p}/${j}/${n}`;
  return {
    store,
    dir: (p, j) => `/files/${p}/${j}`,
    write: (p, j, n, t) => {
      store.set(key(p, j, n), t);
    },
    read: (p, j, n) => store.get(key(p, j, n)) ?? null,
    list: (p, j) =>
      [...store.keys()]
        .filter((k) => k.startsWith(`${p}/${j}/`))
        .map((k) => k.slice(`${p}/${j}/`.length))
        .sort(),
    forgetSession: () => {},
  };
}

/** Puts a new todo among the items, as the plan does. @returns {string} its id */
function addedTodo(/** @type {Map<string, unknown>} */ items, /** @type {string} */ title) {
  const id = `n${items.size + 1}`;
  items.set(`todo:${id}`, { key: `todo:${id}`, source: 'todo', id, title, body: title, provenance: { trusted: true } });
  return id;
}

/** Everything the engine is given, with calls recorded in `calls` as `[name, ...args]`. */
function buildDeps(/** @type {Record<string, unknown>} */ over, /** @type {import('./factory-rig').Call[]} */ calls, /** @type {{ t: number }} */ clock) {
  const rec =
    (/** @type {string} */ name, /** @type {unknown} */ value) =>
    (/** @type {unknown[]} */ ...args) => {
      calls.push([name, ...args]);
      return isFn(value) ? value(...args) : value;
    };
  const asyncRec = (/** @type {string} */ name, /** @type {unknown} */ value) => rec(name, async (/** @type {unknown[]} */ ...args) => (isFn(value) ? value(...args) : value));
  const db = memoryDatabase();
  const store = new FactoryStore(db, { now: () => new Date(clock.t) });
  /** @type {Map<string, import('./factory-rig').WorkItem>} */
  const items = new Map();
  /** @type {import('./factory-rig').EngineState} */
  const state = {
    repo: 'o/r',
    ids: 0,
    trusted: [],
    added: new Set(),
    comments: [],
    gate: () => ({
      report: { pass: true, exitCode: 0, seconds: 1, commit: HEAD, protected: [], scriptsChanged: false, logTail: 'ok' },
      log: 'all good\n',
    }),
    quota: () => ({ sessionPercent: 10, weekPercent: 10, resetsAt: null, pausedBy: null }),
    preflight: () => ({ ok: true, local: false, maxLevel: 'merge', repo: state.repo, items: [] }),
  };
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-rig-'));
  const gitOps = {
    fetch: asyncRec('fetch', undefined),
    addWorktree: asyncRec('addWorktree', (/** @type {{ branch: string }} */ spec) => {
      state.added.add(spec.branch);
    }),
    removeWorktree: asyncRec('removeWorktree', (/** @type {string} */ repoDir, /** @type {string} */ dir, /** @type {{ deleteBranch?: string }} */ opts = {}) => {
      state.added.delete(opts.deleteBranch);
      return { branchError: null };
    }),
    head: asyncRec('head', HEAD),
    changes: asyncRec('changes', []),
    diff: asyncRec('diff', ''),
    commitMessages: asyncRec('commitMessages', ['feat(x): do it']),
    addedPaths: async () => [],
    isClean: asyncRec('isClean', true),
    push: asyncRec('push', undefined),
    remoteHead: asyncRec('remoteHead', 'r1'),
    remoteRefs: asyncRec('remoteRefs', { 'refs/heads/main': 'r1' }),
    isAncestor: asyncRec('isAncestor', false),
    merge: asyncRec('merge', { ok: true }),
    openMerge: asyncRec('openMerge', null),
    abortMerge: asyncRec('abortMerge', undefined),
    // A job's branch, asked in a repository, exists once a worktree was added for it; any other ref (a base, a tip in a worktree) is at HEAD.
    resolveRef: asyncRec('resolveRef', (/** @type {string} */ dir, /** @type {string} */ ref) => {
      if (ref.startsWith('refs/remotes/')) return 'r1'; // where the fake remote's branches are (remoteHead's answer)
      const inWorktree = store.listJobs(P).some((job) => job.worktree === dir);
      return ref.startsWith('refs/heads/job/') && !inWorktree && !state.added.has(ref.slice('refs/heads/'.length)) ? null : HEAD;
    }),
    worktreeBranch: asyncRec('worktreeBranch', null),
    attachWorktree: asyncRec('attachWorktree', undefined),
    packageChanges: asyncRec('packageChanges', { dependencies: false, scripts: false, version: false, sharedRef: false }),
    submoduleChanges: asyncRec('submoduleChanges', []),
    initSubmodules: asyncRec('initSubmodules', undefined),
    defaultBranch: asyncRec('defaultBranch', 'main'),
  };
  const github = {
    listLabeledIssues: asyncRec('listLabeledIssues', []),
    issue: asyncRec('issue', {}),
    issueComments: asyncRec('issueComments', () => state.comments),
    labelActor: asyncRec('labelActor', null),
    canWrite: asyncRec('canWrite', true),
    commentIssue: asyncRec('commentIssue', undefined),
    findOpenPr: asyncRec('findOpenPr', null),
    mergedPr: asyncRec('mergedPr', false),
    createDraftPr: asyncRec('createDraftPr', { number: 7, url: 'https://example.test/pull/7' }),
    prView: asyncRec('prView', { number: 7, url: 'https://example.test/pull/7', state: 'OPEN', isDraft: true, headRefOid: HEAD, baseRefName: 'main', mergeable: 'MERGEABLE', mergeCommit: null }),
    markReady: asyncRec('markReady', undefined),
    closePr: asyncRec('closePr', undefined),
    editBase: asyncRec('editBase', undefined),
    mergePr: asyncRec('mergePr', undefined),
    baseProtection: asyncRec('baseProtection', true),
    prChecks: asyncRec('prChecks', { state: 'pass', commit: HEAD, failed: [] }),
    commitChecks: asyncRec('commitChecks', { state: 'pass', commit: HEAD, failed: [] }),
    failingChecks: asyncRec('failingChecks', []),
    checkLog: asyncRec('checkLog', null),
    checksBefore: asyncRec('checksBefore', { state: 'pass', commit: HEAD, failed: [] }),
    prFeedback: asyncRec('prFeedback', []),
    securityAlerts: asyncRec('securityAlerts', []),
    revertPr: asyncRec('revertPr', { number: 8, url: 'https://example.test/pull/8' }),
    repoMeta: asyncRec('repoMeta', {}),
  };
  const files = memoryFiles(new Map());
  const impl = stageDefaults(0.5, files);
  const passed =
    (/** @type {import('./factory-rig').StageName} */ name) =>
    (/** @type {FactoryJob} */ job, /** @type {unknown[]} */ ...rest) => {
      calls.push([`stage:${name}`, job.id]);
      return withAcceptance(stages.impl[name](job, ...rest));
    };
  /** @type {import('./factory-rig').EngineDeps['stages']} */
  const stages = { impl, opinion: passed('opinion'), intake: passed('intake'), spec: passed('spec'), build: passed('build'), review: passed('review'), approve: passed('approve') };
  /** @type {import('./factory-rig').EngineDeps} */
  const deps = {
    store,
    files,
    sources: {
      list: asyncRec('sources.list', []),
      get: async (/** @type {string} */ p, /** @type {string} */ key) => items.get(key) ?? null,
      trustedIssues: async () => state.trusted,
    },
    stages,
    gitOps,
    github,
    repoOf: async () => state.repo,
    runGate: async (/** @type {FactoryJob} */ job, /** @type {string} */ purpose) => {
      calls.push(['runGate', job.id, purpose]);
      return state.gate({ job, purpose });
    },
    quota: {
      check: async (/** @type {string} */ p) => {
        calls.push(['quota', p]);
        return state.quota(p);
      },
    },
    preflight: async (/** @type {unknown[]} */ ...args) => {
      calls.push(['preflight', ...args]);
      return state.preflight();
    },
    projectIds: () => [P],
    projectName: () => 'Proj',
    defaultFolder: () => FOLDER,
    projectFolders: () => [FOLDER],
    planOps: (/** @type {string} */ p, /** @type {{ op: string, text?: string }[]} */ ops) => {
      calls.push(['planOps', p, ops]);
      const created = ops.filter(({ op }) => op === 'add_todo').map(({ text }) => addedTodo(items, String(text)));
      return { ok: true, created };
    },
    notify: rec('notify', undefined),
    notifyProject: rec('notifyProject', undefined),
    emit: rec('emit', undefined),
    openSession: asyncRec('openSession', { ok: true }),
    setupWorktree: asyncRec('setupWorktree', { ok: true }),
    takeShots: asyncRec('takeShots', null),
    worktreesRoot: path.join(root, 'worktrees'),
    now: () => new Date(clock.t),
    newId: () => `session-${++state.ids}`,
    sleep: asyncRec('sleep', undefined),
    log: rec('log', undefined),
    ...over,
  };
  return { deps, store, items, state, root, gitOps, github };
}

/** What the items come from. @returns {value is import('./factory-rig').FactorySource} */
const isSource = (/** @type {unknown} */ value) => value === 'plan' || value === 'todo' || value === 'issue';

/** An engine over the fakes: `h.engine`, `h.deps`, `h.calls`, helpers below. @returns {import('./factory-rig').Rig} */
function createRig(/** @type {Record<string, unknown>} */ over = {}) {
  const clock = { t: Date.UTC(2026, 11, 18, 10, 0, 0) };
  /** @type {import('./factory-rig').Call[]} */
  const calls = [];
  const built = buildDeps(over, calls, clock);
  const engine = createFactoryEngine(built.deps);
  /** @type {import('./factory-rig').Rig['enable']} */
  const enable = (patch = {}) => {
    const settings = {
      ...defaultFactorySettings(),
      enabled: true,
      enabledAt: '2026-12-01T00:00:00.000Z',
      folders: { [FOLDER]: { ...defaultFolderSettings(), checkCommand: 'npm test' } },
      ...patch,
      // The engine stops where the transitions say, unless a test turns its recoveries on.
      rules: { ...defaultFactorySettings().rules, recover: false, ...patch.rules },
    };
    built.store.saveSettings(P, settings);
    return settings;
  };
  /** @type {import('./factory-rig').Rig['item']} */
  const makeItem = (key = 'todo:t1', extra = {}) => {
    const [source, id] = key.split(':');
    if (!isSource(source)) throw new TypeError(`no source named ${source}`);
    const item = { key, source, id, title: `Item ${id}`, body: 'do it', provenance: { trusted: true }, ...extra };
    built.items.set(key, item);
    return item;
  };
  /** Saves a job in the store, with sensible defaults. @type {import('./factory-rig').Rig['job']} */
  const makeJob = (extra = {}) => {
    const seq = extra.seq ?? built.store.nextSeq(P);
    const item = extra.item ?? makeItem(`todo:t${seq}`);
    const at = new Date(clock.t).toISOString();
    /** @type {FactoryJob} */
    const job = {
      id: `${String(seq).padStart(3, '0')}-job`,
      projectId: P,
      seq,
      item,
      folder: FOLDER,
      stage: 'queued',
      level: 'pr',
      round: 0,
      roundLimit: 3,
      surfaces: [],
      reviewers: { code: 'sonnet' },
      reviews: {},
      baseBranch: 'main',
      dependsOn: [],
      costUsd: 0,
      createdAt: at,
      updatedAt: at,
      ...extra,
    };
    built.store.saveJob(job);
    return job;
  };
  const get = (/** @type {string} */ id) => built.store.getJob(P, id);
  /** Ticks until nothing runs and nothing changes. */
  const settle = async () => {
    let previous = '';
    for (let i = 0; i < 200; i += 1) {
      await engine.tick();
      await new Promise((resolve) => setImmediate(resolve));
      const { jobs } = engine.state(P);
      const signature = JSON.stringify(jobs.map((j) => [j.id, j.stage, j.round]));
      if (!jobs.some((j) => j.active) && signature === previous) return;
      previous = signature;
    }
    throw new Error('the engine did not settle');
  };
  /** A promise and its resolver, for a fake that must wait. @type {import('./factory-rig').Rig['gate']} */
  const gate = () => {
    /** @type {((value?: unknown) => void) | undefined} */
    let release;
    /** @type {Promise<unknown>} */
    const promise = new Promise((resolve) => {
      release = resolve;
    });
    if (!release) throw new Error('a promise calls its executor at once');
    return { promise, release };
  };
  return {
    ...built,
    engine,
    calls,
    clock,
    P,
    FOLDER,
    HEAD,
    enable,
    item: makeItem,
    job: makeJob,
    get,
    settle,
    gate,
    stage: (id) => get(id)?.stage,
    names: (name) => calls.filter((c) => c[0] === name),
    notices: () => calls.filter((c) => c[0] === 'notify').map((c) => `${c[3]}|${c[4]}`),
    logs: () => calls.filter((c) => c[0] === 'log').map((c) => c[1]),
    events: (id) => built.store.events(P, id, 200).map((e) => e.kind),
    cleanup: () => fs.rmSync(built.root, { recursive: true, force: true }),
  };
}

module.exports = { createRig, P, FOLDER, HEAD };
