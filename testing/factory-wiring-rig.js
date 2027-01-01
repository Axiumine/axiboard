// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rig of the tests of the factory's wiring (src/main/app/factory-wiring.ts): everything main.ts hands over and the world
// behind it, scripted. The database is in memory, git, gh, the usage endpoint and the shell are fakes, and the engine, the stage
// runner and the job files are the real ones.
/** @type {typeof import('node:assert/strict')} */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('./paths');
const { fakeIpc, wrappers } = require('./fake-ipc');
const { memoryDatabase } = require('./memory-sqlite');
const { shellAnswer } = require('./factory-shell');
const { systemSecrets } = require('./system-secrets');

/** @type {import('./factory-wiring-fakes').WiringModule} */
const { buildFactory } = require(paths.file('src/main/app/factory-wiring'));
/** @type {typeof import('../src/main/factory/store')} */
const { FactoryStore } = require(paths.file('src/main/factory/store'));

/** @typedef {import('./factory-wiring-fakes').WiringRig} WiringRig */
/** @typedef {import('./factory-wiring-fakes').ShellSpec} ShellSpec */

const SUMMARY = ['one'];
const OUTPUTS = {
  intake: { decision: 'ACCEPT', risk: 'low', surfaces: [], rescoped: false, summary: SUMMARY, scope: 'Do it.', why: 'Clear.', questions: [], assumed: [], rest: [], dependsOn: [] },
  spec: { title: 'Do it', summary: SUMMARY, context: 'src/a.ts', requirements: ['It works'], acceptance: [{ criterion: 'Works', verify: 'npm test' }], outOfScope: [], assumptions: [], touches: ['src/a.ts'] },
  build: { status: 'READY', summary: SUMMARY, changes: ['src/a.ts'], acceptance: [{ criterion: 'Works', met: true, evidence: 'npm test passed' }], validation: ['npm test: passed'], log: 'Done.', blocked: '' },
  review: { verdict: 'PASS', summary: SUMMARY, findings: [], notes: [] },
  approve: { decision: 'APPROVE', summary: SUMMARY, why: 'Fine.', acceptance: [{ criterion: 'Works', met: true, how: 'ran it' }], forHuman: '', kind: 'none' },
};
const SHA = 'a'.repeat(40);
const BUILDER = 'builder-run-1';
const resultLine = (/** @type {unknown} */ structured) => `${JSON.stringify({ type: 'result', is_error: false, structured_output: structured, total_cost_usd: 0.1, session_id: BUILDER, duration_ms: 5 })}\n`;
const codexEvents = (/** @type {unknown} */ structured) =>
  [
    { type: 'thread.started', thread_id: 'codex-thread-1' },
    { type: 'item.completed', item: { type: 'agent_message', text: JSON.stringify(structured) } },
    { type: 'turn.completed', usage: { input_tokens: 100, cached_input_tokens: 10, output_tokens: 20, reasoning_output_tokens: 5 } },
  ]
    .map((event) => `${JSON.stringify(event)}\n`)
    .join('');
const opencodeEvents = (/** @type {unknown} */ structured) =>
  [
    { type: 'step_start', part: {} },
    { type: 'text', part: { text: JSON.stringify(structured) } },
    { type: 'step_finish', part: { reason: 'stop', cost: 0, tokens: { input: 10, output: 5, reasoning: 1, cache: { read: 2, write: 0 } } } },
  ]
    .map((event) => `${JSON.stringify(event)}\n`)
    .join('');
const FAILED = { code: 1, stdout: '', stderr: 'boom\n', timedOut: false, cancelled: false };
const GITHUB = { host: 'github.com', owner: 'o', repo: 'r', remote: 'origin' };
const MERGED = { stdout: JSON.stringify({ number: 5, url: 'https://github.test/o/r/pull/5', state: 'MERGED', isDraft: false, headRefOid: SHA, baseRefName: 'main', mergeable: 'UNKNOWN' }), stderr: '', code: 0 };

/** Everything main.ts hands over and the world behind it, scripted; `over` replaces parts of either. */
function rig(/** @type {import('node:test').TestContext} */ t, /** @type {import('./factory-wiring-fakes').Over} */ over = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-factory-wiring-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const db = memoryDatabase();
  /** @type {import('./factory-wiring-fakes').Seen} */
  const seen = { emitted: [], warned: [], sent: [], launched: [], applied: [], shell: [], git: [], gh: [], usage: 0, codexUsage: 0, sinks: [], fetched: [], cbm: [], awake: [], keptSettings: new Map() };
  const projects = [
    { id: 'p1', name: 'Alpha' },
    { id: 'p2', name: 'Beta' },
  ];
  /** @type {unknown[]} A run is a result, or 'fail' (the inferred type is the one of OUTPUTS' values). */
  const runs = [...(over.runs ?? Object.values(OUTPUTS))];
  const deps = {
    dataDir,
    db,
    listProjects: () => projects,
    log: { warn: (/** @type {unknown[]} */ ...args) => seen.warned.push(args) },
    emit: (/** @type {unknown[]} */ ...event) => seen.emitted.push(event),
    addSink: (/** @type {unknown} */ sink) => seen.sinks.push(sink),
    wrappers,
    projects: {
      planTools: () => ({
        read: () => ({ ok: true, phases: [], todos: [{ id: 't1', text: 'Add the thing', done: false, archivedAt: null }] }),
        applyOps: (/** @type {unknown[]} */ ...args) => {
          seen.applied.push(args);
          return over.applied ?? { ok: true, changed: true };
        },
      }),
      projectGitFolders: () => [{ path: '/repo' }, { path: '/second' }],
      claudeAccountOf: () => '/home/me/.claude-work',
      envFilesFor: async () => ['/repo/.axiboard.env'],
      launchContext: () => null,
    },
    claudeAccounts: { ids: () => ['default', '/home/me/.claude-work'], has: () => true, configDir: () => '/home/me/.claude-work' },
    notifications: {
      send: (/** @type {unknown[]} */ ...args) => {
        seen.sent.push(args);
        return over.send ?? { id: 1 };
      },
    },
    sessionLauncher: {
      launch: async (/** @type {ShellSpec} */ spec) => {
        seen.launched.push(spec);
        return over.launch ?? { sessionId: spec.sessionId };
      },
    },
    shell: {
      resolveShell: () => ({ path: '/bin/bash' }),
      isWslShell: () => false,
      claudeAccountPrefix: () => 'export CLAUDE_CONFIG_DIR=x; ',
      effectiveShellProfileId: () => 'bash',
    },
    cleanPtyEnv: { PATH: '/usr/bin' },
    isTokenVar: () => false,
    getSetting: (/** @type {string} */ key) => seen.keptSettings.get(key) ?? null,
    setSetting: (/** @type {string} */ key, /** @type {unknown} */ value) => {
      seen.keptSettings.set(key, value);
    },
    // The app's session with CBM: `over.cbm(tool, args)` answers a call, and `over.cbmBinary` is where its program is.
    cbm: {
      call: async (/** @type {string} */ tool, /** @type {unknown} */ args) => {
        seen.cbm.push([tool, args]);
        return over.cbm ? over.cbm(tool, args) : { projects: [] };
      },
      // tools/list, which the graph server reads (`over.cbmTools` is CBM's list of tools).
      request: async (/** @type {string} */ method) => ({ tools: method === 'tools/list' ? (over.cbmTools ?? []) : [] }),
      refresh: () => (over.cbmBinary === undefined ? null : { path: over.cbmBinary, ok: true }),
    },
    knowledge: { settingsFor: () => over.graphs ?? { names: {}, indexed: {} } },
    ...(over.queue === undefined ? {} : { queue: over.queue }),
  };
  let clock = Date.UTC(2026, 11, 18, 10, 0, 0);
  const io = {
    git: async (/** @type {string[]} */ args, /** @type {string} */ cwd) => {
      seen.git.push([args, cwd]);
      const [command] = args;
      // A test may answer a git call of its own first.
      const own = over.git?.(args, cwd);
      if (own !== undefined) return own;
      // A job's branch is never in the base branch here: a ready job waits for the person.
      if (command === 'merge-base') return { code: 1, stdout: '', stderr: '' };
      if (command === 'log') return { code: 0, stdout: 'feat(thing): add the thing\0', stderr: '' };
      // The branch of a job does not exist in the repository until its worktree is added.
      if (command === 'rev-parse' && cwd === '/repo' && String(args[3]).startsWith('refs/heads/job/')) return { code: 1, stdout: '', stderr: '' };
      // No merge is ever left open in a worktree here.
      if (args.includes('MERGE_HEAD')) return { code: 1, stdout: '', stderr: '' };
      if (command === 'rev-parse') return { code: 0, stdout: `${SHA}\n`, stderr: '' };
      if (command === 'show') return { code: 128, stdout: '', stderr: 'fatal: no package.json' };
      return { code: 0, stdout: command === 'diff' ? 'DIFF' : '', stderr: '' };
    },
    gh: async (/** @type {string[]} */ args) => {
      seen.gh.push(args);
      return over.gh ? over.gh(args) : { stdout: '', stderr: '', code: 0 };
    },
    targetFor: async (/** @type {string} */ folder, /** @type {string | null} */ remote) => over.targetFor?.(folder, remote) ?? (over.target ? { target: over.target } : { failure: { error: 'no github remote', code: 'no-github-remote' } }),
    repoArg: (/** @type {{ owner: string, repo: string }} */ target) => `${target.owner}/${target.repo}`,
    fetchUsage: async () => {
      seen.usage += 1;
      return { five_hour: { utilization: 5 }, seven_day: { utilization: 10 } };
    },
    runShell: async (/** @type {ShellSpec} */ spec) => {
      seen.shell.push(spec);
      if (spec.binary === 'sh') return shellAnswer(spec, { stdout: 'checks ok\n' });
      if (spec.cli === 'codex') {
        const text = codexEvents(present(over.codexRuns).shift());
        spec.onStdout?.(text);
        return { code: 0, stdout: text, stderr: '', timedOut: false, cancelled: false };
      }
      if (spec.cli === 'opencode') {
        const answers = present(over.opencodeRuns);
        const text = typeof answers[0] === 'string' ? String(answers.shift()) : opencodeEvents(answers.shift());
        spec.onStdout?.(text);
        return { code: 0, stdout: text, stderr: '', timedOut: false, cancelled: false };
      }
      // A test may act while a run of Claude Code is going on (read the code graph server, say).
      await over.duringRun?.(spec);
      const next = runs.shift();
      if (next === 'fail') return FAILED;
      // A string that is JSON is the CLI's own result line, as it printed it.
      const line = typeof next === 'string' && next.startsWith('{') ? `${next}\n` : resultLine(next);
      spec.onStdout?.(line);
      return { code: 0, stdout: line, stderr: '', timedOut: false, cancelled: false };
    },
    findBinary: (/** @type {string} */ name) => {
      /** @type {Record<string, string | null>} */
      const installed = { claude: over.noClaude ? null : '/opt/bin/claude', codex: over.codex ?? null, opencode: over.opencode ?? null };
      return installed[name] ?? null;
    },
    fetchCodexUsage: async () => {
      seen.codexUsage += 1;
      return over.codexUsage ?? null;
    },
    codexAuthMode: () => over.codexAuth ?? 'chatgpt',
    codexHome: () => '/home/me/.codex',
    platform: over.platform ?? 'darwin',
    env: { PATH: '/usr/bin' },
    home: '/home/me',
    now: () => new Date(clock),
    newId: () => 'session-new',
    // OpenRouter answers what `over.fetch(url)` says; the keychain is a reversible stand-in.
    fetch: async (/** @type {string} */ url, /** @type {{ headers?: unknown }} */ init) => {
      seen.fetched.push([url, init.headers]);
      return over.fetch ? over.fetch(url) : { ok: false, status: 500, json: async () => ({}) };
    },
    secrets:
      over.secrets ??
      systemSecrets(() => ({
        isAsyncEncryptionAvailable: async () => over.keychain !== false,
        encryptStringAsync: async (text) => Buffer.from(`sealed:${text}`),
        decryptStringAsync: async (data) => ({ result: data.toString().replace(/^sealed:/, ''), shouldReEncrypt: false }),
      })),
    statfs: async () => ({ bavail: 10_000_000, bsize: 4096 }),
    // A folder of the project has its .git here unless a test says it has not (the folders in these tests are not on the disk).
    exists: (/** @type {string} */ file) => (over.exists ? over.exists(file) : file.endsWith('/.git') || fs.existsSync(file)),
    realpath: (/** @type {string} */ file) => fs.realpathSync(file),
    sleep: async () => undefined,
    powerSaveBlocker: () => ({
      start: (/** @type {string} */ type) => {
        seen.awake.push(type);
        return 7;
      },
      stop: (/** @type {number} */ id) => {
        seen.awake.push(id);
      },
    }),
    machine: over.machine ?? (() => ({ load: 0.5, cpus: 4, freeMb: 8000 })),
  };
  const ipc = fakeIpc();
  const factory = buildFactory(ipc.ipcMain, deps, io);
  return {
    ...seen,
    seen,
    dataDir,
    db,
    deps,
    io,
    ipc,
    factory,
    projects,
    advance: (/** @type {number} */ ms) => {
      clock += ms;
    },
    store: new FactoryStore(db),
  };
}

/** A list the test had to give. @template T @param {T | undefined} value */
function present(value) {
  if (value === undefined) throw new TypeError('the test gave no runs for this program');
  return value;
}

/** Waits until `done()` holds, giving the engine's async steps room to run. */
async function until(/** @type {() => unknown} */ done, /** @type {string} */ what) {
  for (const end = performance.now() + 60_000; performance.now() < end;) {
    if (done()) return;
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
  assert.fail(`never reached: ${what}`);
}

/** `until` for a condition that has to ask. */
async function untilAsync(/** @type {() => unknown} */ done, /** @type {string} */ what) {
  for (const end = performance.now() + 60_000; performance.now() < end;) {
    if (await done()) return;
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
  assert.fail(`never reached: ${what}`);
}

const quiet = () => new Promise((resolve) => setTimeout(resolve, 30));
const SETTINGS = { defaultFolder: '/repo', folders: { '/repo': { checkCommand: 'npm test', setupCommand: 'npm ci' } } };

/** Enables project p1 for /repo, as the Factory tab does. */
async function enable(/** @type {WiringRig} */ r, patch = SETTINGS) {
  const saved = await r.ipc.invoke('save-factory-settings', 'p1', patch);
  assert.equal(!!saved && typeof saved === 'object' && 'ok' in saved && saved.ok, true);
  assert.deepEqual(await r.ipc.invoke('factory-action', 'p1', { op: 'consent', what: 'enable' }), { ok: true });
}

/** What the n-th `claude` run was told. */
const claudePrompt = (/** @type {WiringRig} */ r, /** @type {number} */ n) => r.shell.filter((spec) => spec.binary !== 'sh')[n].stdin;

const jobsOf = (/** @type {WiringRig} */ r) => r.store.listJobs('p1');
const stageOf = (/** @type {WiringRig} */ r) => jobsOf(r)[0]?.stage;

/** A job of another item, in the stage given, saved as the engine would have. */
function saveOther(/** @type {WiringRig} */ r, /** @type {string} */ id, /** @type {import('./factory-wiring-fakes').FactoryJob['stage']} */ stage) {
  /** @type {import('./factory-wiring-fakes').WorkItem} */
  const item = { key: `todo:${id}`, source: 'todo', id, title: `Other ${id}`, body: 'x', provenance: { trusted: true } };
  r.store.saveJob({
    id: `00${id}-other`,
    projectId: 'p1',
    seq: Number(id),
    item,
    folder: '/repo',
    stage,
    level: 'pr',
    round: 1,
    roundLimit: 3,
    surfaces: [],
    reviewers: {},
    reviews: {},
    baseBranch: 'main',
    dependsOn: [],
    costUsd: 0,
    createdAt: '2026-12-18T09:00:00.000Z',
    updatedAt: '2026-12-18T09:00:00.000Z',
  });
}

/** A job whose pull request is open, saved as the engine would have. */
function savePrReady(/** @type {WiringRig} */ r) {
  /** @type {import('./factory-wiring-fakes').WorkItem} */
  const item = { key: 'todo:t1', source: 'todo', id: 't1', title: 'Add the thing', body: 'Add the thing', provenance: { trusted: true } };
  r.store.saveJob({
    id: '001-add',
    projectId: 'p1',
    seq: 1,
    item,
    folder: '/repo',
    stage: 'pr-ready',
    level: 'pr',
    round: 1,
    roundLimit: 3,
    surfaces: [],
    reviewers: {},
    reviews: {},
    baseBranch: 'main',
    pr: { number: 5, url: 'https://github.test/o/r/pull/5' },
    dependsOn: [],
    costUsd: 0,
    createdAt: '2026-12-18T09:00:00.000Z',
    updatedAt: '2026-12-18T09:00:00.000Z',
  });
}

module.exports = {
  BUILDER,
  FAILED,
  opencodeEvents,
  GITHUB,
  MERGED,
  OUTPUTS,
  SETTINGS,
  SHA,
  claudePrompt,
  codexEvents,
  enable,
  jobsOf,
  quiet,
  resultLine,
  rig,
  saveOther,
  savePrReady,
  stageOf,
  until,
  untilAsync,
};
