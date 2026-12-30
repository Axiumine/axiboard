// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
// Run with Electron-as-Node and an isolated AXIBOARD_DATA_DIR. The baseline
// loads the committed cache implementation; neither mode changes transcripts.
if (!process.env.AXIBOARD_DATA_DIR) throw new Error('Set an isolated AXIBOARD_DATA_DIR');
const path = require('path');
const os = require('os');
const { monitorEventLoopDelay, performance } = require('perf_hooks');

// The main-process modules are TypeScript with `module.exports = api`, which the
// type checker does not follow through require: these are the parts used here.
/**
 * @typedef {object} ProfileDb
 * @property {(key: string, value: unknown) => void} setSetting
 * @property {() => unknown[]} getAllCached
 * @property {() => void} closeDb
 */
/**
 * @typedef {object} ProfileIndexer
 * @property {() => Promise<{ error?: string }>} populate
 * @property {() => Promise<{ error?: string }>} reconcile
 * @property {() => Promise<void>} close
 */
/**
 * What the baseline's session cache is started with.
 * @typedef {{ PROJECTS_DIR: string, db: ProfileDb, activeSessions: Map<string, unknown>, getMainWindow: () => null, log: { info: (text: string) => void } }} SessionCacheContext
 */
/**
 * @typedef {object} LegacySessionCache
 * @property {(context: SessionCacheContext) => void} init
 * @property {() => unknown} populateCacheViaWorker
 * @property {() => Promise<unknown>} reconcileCacheFromFilesystem
 */
/** A module as Node builds it, with the two internals the baseline uses. */
/** @typedef {Omit<NodeJS.Module, 'exports'> & { exports: LegacySessionCache, _compile(code: string, filename: string): void }} CompilableModule */

// The main-process modules and the indexing worker are TypeScript. Without a
// loader, run again with tsx in NODE_OPTIONS, which the worker threads inherit
// too (as testing/run-node-tests.mjs does); ELECTRON_RUN_AS_NODE carries over.
if (!/(^|[\s=/\\])tsx([\s/\\]|$)/.test([...process.execArgv, process.env.NODE_OPTIONS].join(' ')) && !process.env.AXIBOARD_PROFILE_TSX) {
  const { spawnSync } = require('child_process');
  const { pathToFileURL } = require('url');
  const importFlag = `--import=${pathToFileURL(require.resolve('tsx')).href}`;
  const env = { ...process.env, AXIBOARD_PROFILE_TSX: '1', NODE_OPTIONS: [process.env.NODE_OPTIONS, importFlag].filter(Boolean).join(' ') };
  const result = spawnSync(process.execPath, [__filename, ...process.argv.slice(2)], { env, stdio: 'inherit' });
  process.exit(result.status ?? 1);
}

/** @type {ProfileDb} */
const db = module.require('../src/main/db');
/** @type {{ SessionIndexer: new (options: { projectsDir: string, onError: (err: unknown) => void }) => ProfileIndexer }} */
const { SessionIndexer } = module.require('../src/main/session-indexer');
const mode = process.argv[2] || 'worker';
const projectsDir = path.join(os.homedir(), '.claude', 'projects');
const delay = monitorEventLoopDelay({ resolution: 10 });
delay.enable();
let heartbeatMaxMs = 0;
let previous = performance.now();
let ticks = 0;
const heartbeat = setInterval(() => {
  const now = performance.now();
  heartbeatMaxMs = Math.max(heartbeatMaxMs, now - previous - 20);
  previous = now;
  ticks++;
}, 20);
let dbWriteMaxMs = 0;
// Optional contention probe: emulate saving a UI preference while the worker
// indexes. Use in a separate run so the primary benchmark remains comparable.
const writeProbe = process.env.AXIBOARD_PROFILE_WRITES
  ? setInterval(() => {
      const started = performance.now();
      db.setSetting('_index_profile_probe', ticks);
      dbWriteMaxMs = Math.max(dbWriteMaxMs, performance.now() - started);
    }, 200)
  : null;

/**
 * session-cache as committed at HEAD: its file name beside the current one, and its code as CommonJS.
 * @returns {{ filename: string, code: string }}
 */
function committedSessionCache() {
  const { execFileSync } = require('child_process');
  // The committed session-cache: session-cache.ts since the TypeScript port
  // (compiled to CommonJS with esbuild), session-cache.js at older refs.
  const dir = path.join(__dirname, '..', 'src', 'main');
  /** @param {string} name */
  const committed = (name) => {
    try {
      // eslint-disable-next-line sonarjs/no-os-command-from-path -- the developer's own git
      return execFileSync('git', ['show', `HEAD:./${name}`], {
        cwd: dir,
        encoding: 'utf8',
        maxBuffer: 2 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
    } catch {
      return null;
    }
  };
  const tsSource = committed('session-cache.ts');
  const jsSource = tsSource === null ? committed('session-cache.js') : null;
  if (tsSource === null && jsSource === null) throw new Error('No session-cache.ts or session-cache.js at HEAD');
  const filename = path.join(dir, tsSource !== null ? 'session-cache.ts' : 'session-cache.js');
  const code =
    tsSource !== null
      ? require('esbuild').transformSync(tsSource, {
          loader: 'ts',
          format: 'cjs',
          platform: 'node',
          sourcefile: filename,
        }).code
      : String(jsSource);
  return { filename, code };
}

/** Index with the committed session cache: populate it, then reconcile it. */
async function runBaseline() {
  /** @type {{ new (id: string, parent: NodeJS.Module | null | undefined): CompilableModule, _nodeModulePaths(from: string): string[] }} */
  const Module = module.require('module');
  const { filename, code } = committedSessionCache();
  const legacy = new Module(filename, module);
  legacy.filename = filename;
  legacy.paths = Module._nodeModulePaths(path.dirname(filename));
  legacy._compile(code, filename);
  const cache = legacy.exports;
  /** @type {(value?: unknown) => void} */
  let populated;
  const /** @type {Promise<unknown>} */ complete = new Promise((resolve) => {
      populated = resolve;
    });
  cache.init({
    PROJECTS_DIR: projectsDir,
    db,
    activeSessions: new Map(),
    getMainWindow: () => null,
    log: {
      info: (/** @type {string} */ text) => {
        if (text.includes('(done) Indexed')) populated();
      },
    },
  });
  cache.populateCacheViaWorker();
  await complete;
  await cache.reconcileCacheFromFilesystem();
}

(async () => {
  // Prime the delay monitor before initiating work.
  await new Promise((resolve) => setTimeout(resolve, 50));
  const started = performance.now();
  const cpu = process.cpuUsage();
  const utilization = performance.eventLoopUtilization();
  /** @type {ProfileIndexer | undefined} */
  let indexer;
  if (mode === 'baseline') {
    await runBaseline();
  } else {
    indexer = new SessionIndexer({
      projectsDir,
      onError: (/** @type {unknown} */ err) => {
        throw new Error(String(err));
      },
    });
    const result = await (mode === 'warm' ? indexer.reconcile() : indexer.populate());
    if (result.error) throw new Error(result.error);
  }
  const elapsedMs = performance.now() - started;
  // Let the heartbeat record the last synchronous job's delay.
  await new Promise((resolve) => setTimeout(resolve, 30));
  const cpuUsed = process.cpuUsage(cpu);
  const elu = performance.eventLoopUtilization(utilization);
  console.log(
    JSON.stringify({
      mode,
      elapsedMs: Math.round(elapsedMs),
      heartbeatMaxMs: Math.round(heartbeatMaxMs),
      ticks,
      eventLoopMaxMs: Math.round(delay.max / 1e6),
      eventLoopP99Ms: Math.round(delay.percentile(99) / 1e6),
      mainEventLoopUtilization: +elu.utilization.toFixed(3),
      averageCpuCores: +((cpuUsed.user + cpuUsed.system) / 1000 / elapsedMs).toFixed(2),
      rssMB: Math.round(process.memoryUsage().rss / 1024 / 1024),
      ...(writeProbe ? { dbWriteMaxMs: Math.round(dbWriteMaxMs) } : {}),
      sessions: db.getAllCached().length,
    }),
  );
  clearInterval(heartbeat);
  if (writeProbe) clearInterval(writeProbe);
  delay.disable();
  if (indexer) await indexer.close();
  db.closeDb();
})().catch((/** @type {unknown} */ err) => {
  console.error(err);
  process.exit(1);
});
