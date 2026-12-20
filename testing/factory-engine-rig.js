// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A factory engine on fakes: the real store (in memory) and the real transitions, with a fake of every other dependency
// (stage runner, git, GitHub, gate, quota, preflight, files, clock). The tests drive it with tick() and read the store.
const fs = require('fs');
const os = require('os');
const path = require('path');
const paths = require('./paths');
const { memoryDatabase } = require('./memory-sqlite');

const { FactoryStore } = require(paths.file('src/main/factory/store'));
const { createFactoryEngine } = require(paths.file('src/main/factory/engine'));
const { defaultFactorySettings, defaultFolderSettings } = require(paths.file('src/common/factory/settings'));
const { specFile } = require(paths.file('src/common/factory/stage-files'));

const P = 'p1';
const FOLDER = '/repo';
const HEAD = 'a'.repeat(40);

/** The normal answer of each stage runner call. */
function stageDefaults(spent, files) {
  const summary = ['one'];
  return {
    intake: async () => ({
      outcome: { stage: 'intake', decision: 'ACCEPT' },
      output: { decision: 'ACCEPT', risk: 'medium', surfaces: [], rescoped: false, summary, scope: 's', why: 'w', questions: [], dependsOn: [] },
      costUsd: spent,
    }),
    spec: async (job) => {
      const output = { title: 'Spec title', summary, context: '', requirements: [], acceptance: [], outOfScope: [], assumptions: [], touches: [] };
      files.write(job.projectId, job.id, 'spec.md', specFile(output, job.item));
      return { outcome: { stage: 'spec' }, output, costUsd: spent };
    },
    build: async (job, input) => ({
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
  };
}

function memoryFiles(store) {
  const key = (p, j, n) => `${p}/${j}/${n}`;
  return {
    store,
    dir: (p, j) => `/files/${p}/${j}`,
    write: (p, j, n, t) => { store.set(key(p, j, n), t); },
    read: (p, j, n) => store.get(key(p, j, n)) ?? null,
    list: (p, j) => [...store.keys()].filter(k => k.startsWith(`${p}/${j}/`)).map(k => k.slice(`${p}/${j}/`.length)).sort(),
  };
}

/** Everything the engine is given, with calls recorded in `calls` as `[name, ...args]`. */
function buildDeps(over, calls, clock) {
  const rec = (name, value) => (...args) => { calls.push([name, ...args]); return typeof value === 'function' ? value(...args) : value; };
  const asyncRec = (name, value) => rec(name, async (...args) => (typeof value === 'function' ? value(...args) : value));
  const db = memoryDatabase();
  const store = new FactoryStore(db, { now: () => new Date(clock.t) });
  const items = new Map();
  const state = { repo: 'o/r', ids: 0, trusted: [], added: new Set(), comments: [] };
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'factory-rig-'));
  const gitOps = {
    fetch: asyncRec('fetch', undefined),
    addWorktree: asyncRec('addWorktree', (spec) => { state.added.add(spec.branch); }),
    removeWorktree: asyncRec('removeWorktree', (repoDir, dir, opts = {}) => { state.added.delete(opts.deleteBranch); return { branchError: null }; }),
    head: asyncRec('head', HEAD),
    changes: asyncRec('changes', []),
    diff: asyncRec('diff', ''),
    commitMessages: asyncRec('commitMessages', ['feat(x): do it']),
    isClean: asyncRec('isClean', true),
    push: asyncRec('push', undefined),
    remoteHead: asyncRec('remoteHead', 'r1'),
    remoteRefs: asyncRec('remoteRefs', { 'refs/heads/main': 'r1' }),
    isAncestor: asyncRec('isAncestor', false),
    merge: asyncRec('merge', { ok: true }),
    // A job's branch, asked in a repository, exists once a worktree was added for it; any other ref (a base, a tip in a worktree) is at HEAD.
    resolveRef: asyncRec('resolveRef', (dir, ref) => {
      if (ref.startsWith('refs/remotes/')) return 'r1'; // where the fake remote's branches are (remoteHead's answer)
      const inWorktree = store.listJobs(P).some(job => job.worktree === dir);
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
    createDraftPr: asyncRec('createDraftPr', { number: 7, url: 'https://example.test/pull/7' }),
    prView: asyncRec('prView', { number: 7, url: 'https://example.test/pull/7', state: 'OPEN', isDraft: true, headRefOid: HEAD, baseRefName: 'main', mergeable: 'MERGEABLE', mergeCommit: null }),
    markReady: asyncRec('markReady', undefined),
    closePr: asyncRec('closePr', undefined),
    editBase: asyncRec('editBase', undefined),
    mergePr: asyncRec('mergePr', undefined),
    baseProtection: asyncRec('baseProtection', true),
    repoMeta: asyncRec('repoMeta', {}),
  };
  const files = memoryFiles(new Map());
  const impl = stageDefaults(0.5, files);
  const stages = { impl };
  for (const name of Object.keys(impl)) {
    stages[name] = (job, ...rest) => { calls.push([`stage:${name}`, job.id]); return stages.impl[name](job, ...rest); };
  }
  const deps = {
    store,
    files,
    sources: {
      list: asyncRec('sources.list', []),
      get: async (p, key) => items.get(key) ?? null,
      trustedIssues: async () => state.trusted,
    },
    stages,
    gitOps,
    github,
    repoOf: async () => state.repo,
    runGate: async (job, purpose) => {
      calls.push(['runGate', job.id, purpose]);
      return state.gate({ job, purpose });
    },
    quota: { check: async (p) => { calls.push(['quota', p]); return state.quota(p); } },
    preflight: async (...args) => { calls.push(['preflight', ...args]); return state.preflight(); },
    projectIds: () => [P],
    projectName: () => 'Proj',
    defaultFolder: () => FOLDER,
    projectFolders: () => [FOLDER],
    planOps: rec('planOps', { ok: true }),
    notify: rec('notify', undefined),
    notifyProject: rec('notifyProject', undefined),
    emit: rec('emit', undefined),
    openSession: asyncRec('openSession', { ok: true }),
    setupWorktree: asyncRec('setupWorktree', { ok: true }),
    worktreesRoot: path.join(root, 'worktrees'),
    now: () => new Date(clock.t),
    newId: () => `session-${++state.ids}`,
    sleep: asyncRec('sleep', undefined),
    log: rec('log', undefined),
    ...over,
  };
  state.gate = () => ({
    report: { pass: true, exitCode: 0, seconds: 1, commit: HEAD, protected: [], scriptsChanged: false, logTail: 'ok' },
    log: 'all good\n',
  });
  state.quota = () => ({ sessionPercent: 10, weekPercent: 10, resetsAt: null, pausedBy: null });
  state.preflight = () => ({ ok: true, local: false, maxLevel: 'merge', repo: state.repo, items: [] });
  return { deps, store, items, state, root, gitOps, github };
}

/** An engine over the fakes: `h.engine`, `h.deps`, `h.calls`, helpers below. */
function createRig(over = {}) {
  const clock = { t: Date.UTC(2026, 11, 18, 10, 0, 0) };
  const calls = [];
  const built = buildDeps(over, calls, clock);
  const engine = createFactoryEngine(built.deps);
  const rig = { ...built, engine, calls, clock, P, FOLDER, HEAD };
  rig.enable = (patch = {}) => {
    const settings = {
      ...defaultFactorySettings(),
      enabled: true,
      enabledAt: '2026-12-01T00:00:00.000Z',
      folders: { [FOLDER]: { ...defaultFolderSettings(), checkCommand: 'npm test' } },
      ...patch,
    };
    built.store.saveSettings(P, settings);
    return settings;
  };
  rig.item = (key = 'todo:t1', extra = {}) => {
    const [source, id] = key.split(':');
    const item = { key, source, id, title: `Item ${id}`, body: 'do it', provenance: { trusted: true }, ...extra };
    built.items.set(key, item);
    return item;
  };
  /** Saves a job in the store, with sensible defaults. */
  rig.job = (extra = {}) => {
    const seq = extra.seq ?? built.store.nextSeq(P);
    const item = extra.item ?? rig.item(`todo:t${seq}`);
    const at = new Date(clock.t).toISOString();
    const job = {
      id: `${String(seq).padStart(3, '0')}-job`, projectId: P, seq, item, folder: FOLDER, stage: 'queued', level: 'pr', round: 0, roundLimit: 3,
      surfaces: [], reviewers: { code: 'sonnet' }, reviews: {}, baseBranch: 'main', dependsOn: [], costUsd: 0, createdAt: at, updatedAt: at, ...extra,
    };
    built.store.saveJob(job);
    return job;
  };
  rig.get = (id) => built.store.getJob(P, id);
  rig.stage = (id) => rig.get(id)?.stage;
  rig.names = (name) => calls.filter(c => c[0] === name);
  rig.notices = () => calls.filter(c => c[0] === 'notify').map(c => `${c[3]}|${c[4]}`);
  rig.logs = () => calls.filter(c => c[0] === 'log').map(c => c[1]);
  rig.events = (id) => built.store.events(P, id, 200).map(e => e.kind);
  /** Ticks until nothing runs and nothing changes. */
  rig.settle = async () => {
    let previous = '';
    for (let i = 0; i < 200; i += 1) {
      await engine.tick();
      await new Promise(resolve => setImmediate(resolve));
      const { jobs } = engine.state(P);
      const signature = JSON.stringify(jobs.map(j => [j.id, j.stage, j.round]));
      if (!jobs.some(j => j.active) && signature === previous) return;
      previous = signature;
    }
    throw new Error('the engine did not settle');
  };
  /** A promise and its resolver, for a fake that must wait. */
  rig.gate = () => {
    let release;
    const promise = new Promise((resolve) => { release = resolve; });
    return { promise, release };
  };
  rig.cleanup = () => fs.rmSync(built.root, { recursive: true, force: true });
  return rig;
}

module.exports = { createRig, P, FOLDER, HEAD };
