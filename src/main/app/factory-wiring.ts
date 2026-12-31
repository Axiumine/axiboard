// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The software factory, put together from what main.ts has (its database, projects, notification centre, session launcher
// and shell helpers) and the outside world it reaches (git, gh, the usage endpoint, the shell). Builds the store, the job
// files, the runners and the engine, registers what the Factory tab asks (factory/ipc.ts), tells the engine when a plan
// changes, and gives back what main.ts starts and stops.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PlanOp } from '../plan-store';
import { FINAL_STAGES } from '../../common/factory/transitions';
import type { FactoryJob, ProviderStatus } from '../../common/factory/types';
import { appSecrets } from './app-secrets';
import { createAwake, electronBlocker } from './factory-awake';
import { codexHome, fetchUsage as fetchCodexUsage, getAuthMode } from '../codex-auth';
import { findBinary } from '../find-binary';
import { baseRefFor } from '../factory/engine-core';
import { createFactoryEngine } from '../factory/engine';
import type { EngineDeps, FactoryEngine } from '../factory/engine-types';
import { createGitOps } from '../factory/git-ops';
import { createFactoryGraph } from '../factory/graph';
import { createGraphServer } from '../factory/graph-server';
import { runGit } from '../factory/git-run';
import { createGithub } from '../factory/github';
import { systemMachine } from '../factory/machine';
import { registerFactory } from '../factory/ipc';
import { createJobFiles } from '../factory/job-files';
import { createLimitHold, createOpenCodeQuota } from '../factory/opencode-quota';
import { preflight } from '../factory/preflight';
import { codexStatus, createSigningProbe } from '../factory/preflight-probes';
import { codexProblem, codexProblemKind, createCodexStatus } from '../factory/provider-status';
import { createCodexQuotaGate } from '../factory/codex-quota';
import { createQuotaGate, createQuotaSources } from '../factory/quota';
import { quotaReserve } from '../agents/quota-reserve';
import { createSources } from '../factory/sources';
import { createStageRunner } from '../factory/stages';
import { FactoryStore } from '../factory/store';
import { createAgentRunner } from '../factory/agent-run';
import type { StageRunner } from '../factory/agent-stage';
import { runClaudeStage } from '../factory/claude-runner';
import { codexRefused, runCodexStage } from '../factory/codex-runner';
import type { IpcMainLike } from '../ipc/handler-types';
import { repoArg, run as runGh, targetFor } from '../pull-requests';
import { bindRemoteFactory } from '../remote-factory';
import { runAtLowPriority } from '../low-priority';
import { claudeUsage } from '../usage-cache';
import { createOpenCodeService, systemFetch } from './factory-opencode';
import { appendLog, configDirOf, createClaudeFinder, createCodexEnvOf, createCodexFinder, createGateRunner, createGitLayoutOf, createLaunchFor, createSandboxOf, createSetup, createShots, readFile, realpath, writeFile } from './factory-launch';
import type { FactoryIo, FactoryWiringDeps } from './factory-wiring-types';
import { isObject } from '../../common/unknown-values';
import { narrowed } from '../../common/narrow';

const CHANNEL = 'factory-changed';

/** The outside world, as the app has it. */
const REAL_IO: FactoryIo = {
  git: runGit,
  gh: runGh,
  targetFor,
  repoArg,
  // The status bar's cache (usage-cache.ts): the endpoint is asked once for each account every minute, whoever asks.
  fetchUsage: claudeUsage.raw,
  fetchCodexUsage,
  codexAuthMode: getAuthMode,
  codexHome,
  platform: process.platform,
  machine: systemMachine,
  runShell: runAtLowPriority,
  findBinary,
  env: process.env,
  home: os.homedir(),
  now: () => new Date(),
  newId: randomUUID,
  fetch: (url, init) => fetch(url, init),
  // Electron is read when the key is first saved or used, never at start-up: tests and workers load this module without it.
  secrets: appSecrets,
  powerSaveBlocker: electronBlocker,
  statfs: (dir) => fs.promises.statfs(dir),
  exists: (file) => fs.existsSync(file),
  realpath: (file) => fs.realpathSync(file),
  sleep: (ms) =>
    new Promise<void>((resolve) => {
      setTimeout(resolve, ms);
    }),
};

/**
 * owner/repo of the folder's GitHub remote, null without one. The factory fetches, pushes and reads the base branch of
 * `origin` only, so a GitHub remote of another name (a mirror beside a GitLab origin, say) is no remote for it: the folder
 * works in local mode, and no branch goes to a place its pull request is not. Origin is asked for by name: gh's default
 * repository (`gh repo set-default`, `remote.<name>.gh-resolved`) may name another remote, and that must not turn a GitHub
 * origin into a local folder.
 */
async function repoOf(io: FactoryIo, folder: string): Promise<string | null> {
  const { target } = await io.targetFor(folder, 'origin');
  return target === undefined || target.remote !== 'origin' ? null : io.repoArg(target);
}

/** The projects as the engine asks about them. */
type ProjectsOf = Pick<EngineDeps, 'projectIds' | 'projectName' | 'defaultFolder' | 'projectFolders'>;

/**
 * The paths of the project's git folders that are repositories; none when they cannot be read. The project's own folder is only
 * listed when it is one, but an attached folder may be any folder (notes, docs): a job could not make a worktree in it.
 */
function gitFolders(deps: FactoryWiringDeps, io: Pick<FactoryIo, 'exists'>, projectId: string): string[] {
  try {
    return deps.projects
      .projectGitFolders(projectId)
      .map((folder) => folder.path)
      .filter((folder) => io.exists(path.join(folder, '.git')));
  } catch {
    return [];
  }
}

function projectsOf(deps: FactoryWiringDeps, io: Pick<FactoryIo, 'exists'>, store: FactoryStore): ProjectsOf {
  return {
    projectIds: () => deps.listProjects().map((project) => project.id),
    projectName: (projectId) => deps.listProjects().find((project) => project.id === projectId)?.name ?? null,
    // Never asked: the user's own choice when there is one, else the project folder when it is a repository (projectGitFolders
    // lists it first), else the first git folder.
    defaultFolder(projectId) {
      const chosen = store.settings(projectId).defaultFolder;
      if (chosen !== undefined && chosen !== '') return chosen;
      return gitFolders(deps, io, projectId)[0] ?? null;
    },
    projectFolders: (projectId) => gitFolders(deps, io, projectId),
  };
}

/**
 * One notice of the factory, through the notification centre, as an agent's notification of `sessionId`, titled with the
 * project's name. What the user must learn of (a merge made alone, merging alone turned on) is not held back by the choice
 * about notifications from agents, nor by the unread cap of the session.
 */
function tell(deps: FactoryWiringDeps, notice: { sessionId: string; projectId: string; body: string; always: boolean }, projectName: (projectId: string) => string | null): void {
  const { sessionId, projectId, body, always } = notice;
  const title = `Factory: ${projectName(projectId) ?? projectId}`;
  const answer = deps.notifications.send(sessionId, { kind: 'agent', title, body }, { always });
  if ('error' in answer) deps.log.warn('[factory] notification', answer.error);
}

/** What the factory tells the user about a job, through the notification centre. */
export function notifyOf(deps: FactoryWiringDeps, projectName: (projectId: string) => string | null): EngineDeps['notify'] {
  return (projectId, job, kind, text) => {
    tell(deps, { sessionId: job.builderSessionId ?? `factory-${job.id}`, projectId, body: text, always: kind === 'merged-alone' }, projectName);
  };
}

/** What the factory tells the user about a project (not one of its jobs), through the notification centre. */
function notifyProjectOf(deps: FactoryWiringDeps, projectName: (projectId: string) => string | null): EngineDeps['notifyProject'] {
  return (projectId, text) => {
    tell(deps, { sessionId: `factory-${projectId}`, projectId, body: text, always: true }, projectName);
  };
}

/** A job's builder session, opened in a terminal like any other session. */
export function openSessionOf(deps: FactoryWiringDeps): EngineDeps['openSession'] {
  return async (job: FactoryJob) => {
    if (job.builderSessionId === undefined) return { error: 'The builder has not started a session for this job.' };
    const result = await deps.sessionLauncher.launch({ mode: 'resume', sessionId: job.builderSessionId });
    return result.error === undefined ? { ok: true } : { error: result.error };
  };
}

const isPlanOp = (value: unknown): value is PlanOp => isObject(value) && typeof value.op === 'string';

/** The ops of the plan the engine makes (it ticks items off), as the factory. */
function planOpsOf(deps: FactoryWiringDeps): EngineDeps['planOps'] {
  return (projectId, ops) => {
    const result = deps.projects.planTools().applyOps(
      projectId,
      ops.map((op) => narrowed(op, isPlanOp, 'a change of the plan')),
      'factory',
    );
    return result.ok ? { ok: true, created: result.created } : { error: result.error };
  };
}

/** The pieces the engine's own dependencies are made from. */
interface Parts {
  store: FactoryStore;
  files: EngineDeps['files'];
  gitOps: EngineDeps['gitOps'];
  github: EngineDeps['github'];
  repoOf: EngineDeps['repoOf'];
  launchFor: ReturnType<typeof createLaunchFor>;
  findClaude: () => string | null;
  findCodex: () => string | null;
  /** What this computer has of Codex, read in the background (provider-status.ts). */
  codex: ReturnType<typeof createCodexStatus>;
  /** OpenCode as a provider: its runner, OpenRouter's models and key, what this computer has of it (factory-opencode.ts). */
  opencode: ReturnType<typeof createOpenCodeService>;
  /** The limit a run of OpenCode reported, held until it is over: the quota source of OpenCode says OpenCode is paused. */
  limit: ReturnType<typeof createLimitHold>;
  /** The code graph of the stages and the worktrees (factory/graph.ts). */
  graph: ReturnType<typeof createFactoryGraph>;
  /** The server that confines each run to the graph of its job (factory/graph-server.ts), on the same CBM session. */
  graphServer: ReturnType<typeof createGraphServer>;
}

/** OpenCode as the app has it: its key in the app's settings, its program on the computer, OpenRouter through the global fetch and, for the builder, Electron's. */
function opencodeOf(deps: FactoryWiringDeps, io: FactoryIo, extra: { limit: Parts['limit']; offered: () => boolean }): Parts['opencode'] {
  return createOpenCodeService({
    dataDir: deps.dataDir,
    offered: extra.offered,
    getSetting: deps.getSetting,
    setSetting: deps.setSetting,
    secrets: io.secrets,
    fetch: io.fetch,
    forward: systemFetch,
    runShell: io.runShell,
    findBinary: io.findBinary,
    env: io.env,
    home: io.home,
    now: io.now,
    newId: io.newId,
    appendLog,
    log: deps.log,
    onLimit: extra.limit.set,
  });
}

/** The code graph of the factory, over the app's CBM session and the graphs the Node Knowledge tab keeps (CBM's cache: `~/.cache`). */
function graphOf(deps: FactoryWiringDeps, io: FactoryIo): Parts['graph'] {
  return createFactoryGraph({
    client: deps.cbm,
    binary: () => {
      const found = deps.cbm.refresh();
      return found?.ok === true ? found.path : null;
    },
    graphOf: (projectId, folder) => {
      const { names, indexed } = deps.knowledge.settingsFor(projectId);
      const name = names[folder];
      return name === undefined ? null : { name, indexed: indexed[folder] === true };
    },
    git: io.git,
    worktreesRoot: path.join(deps.dataDir, 'factory', 'worktrees'),
    cacheDir: path.join(io.home, '.cache', 'codebase-memory-mcp'),
    statfs: io.statfs,
    exists: io.exists,
    realpath: io.realpath,
    platform: io.platform,
    sleep: io.sleep,
    now: () => io.now().getTime(),
    log: (message) => deps.log.warn('[factory]', message),
  });
}

function partsOf(deps: FactoryWiringDeps, io: FactoryIo, projectIds: () => string[]): Parts {
  const findCodex = createCodexFinder(io);
  const limit = createLimitHold(() => io.now().getTime());
  const store = new FactoryStore(deps.db, { now: io.now });
  // OpenCode is off unless a project offers it: while none does, the app starts no `opencode` and asks OpenRouter for nothing.
  const offered = (): boolean => projectIds().some((projectId) => store.settings(projectId).opencodeOffered === true);
  return {
    limit,
    opencode: opencodeOf(deps, io, { limit, offered }),
    graph: graphOf(deps, io),
    graphServer: createGraphServer({ cbm: deps.cbm, log: (message) => deps.log.warn('[factory]', message) }),
    store,
    files: createJobFiles(path.join(deps.dataDir, 'factory', 'jobs')),
    gitOps: createGitOps(io.git, io.sleep),
    github: createGithub(io.gh, io.sleep),
    repoOf: (folder) => repoOf(io, folder),
    launchFor: createLaunchFor(deps),
    findClaude: createClaudeFinder(io),
    findCodex,
    codex: createCodexStatus({
      probe: () => codexStatus({ find: findCodex, authMode: io.codexAuthMode, platform: io.platform }),
      now: () => io.now().getTime(),
      onChange: () => projectIds().forEach((projectId) => deps.emit(CHANNEL, projectId)),
      log: (message) => deps.log.warn('[factory]', message),
    }),
  };
}

/** Claude Code and Codex behind one runner; a stage that names a provider this computer cannot run fails in plain words. */
function agentRunnerOf(deps: FactoryWiringDeps, parts: Parts, io: FactoryIo): StageRunner {
  const codexDeps = {
    run: io.runShell,
    home: io.home,
    codexHome: io.codexHome(),
    dataDir: deps.dataDir,
    gitLayoutOf: createGitLayoutOf(io),
    commandEnvOf: createCodexEnvOf(deps),
    writeFile,
    readFile,
    realpath,
    appendLog,
  };
  return createAgentRunner({
    claude: async (spec) => ({ ...(await runClaudeStage(spec, { run: io.runShell, binary: parts.findClaude() ?? 'claude', appendLog, now: () => io.now().getTime() })), provider: 'claude' as const }),
    codex: async (spec) => {
      // The first probe is waited for: a stage that starts with the app must not read "checking" and fail.
      const status = await parts.codex.ready();
      const problem = codexProblem(status);
      return problem === null ? runCodexStage(spec, { ...codexDeps, binary: parts.findCodex() ?? 'codex' }) : codexRefused(problem, codexProblemKind(status));
    },
    opencode: parts.opencode.runner,
  });
}

/** The runner of the stages: `claude` through the user's shell, in the folders and worktrees of the jobs. */
function stagesOf(deps: FactoryWiringDeps, parts: Parts, io: FactoryIo): EngineDeps['stages'] {
  const { store, files } = parts;
  return createStageRunner({
    files,
    runAgent: agentRunnerOf(deps, parts, io),
    gitOps: parts.gitOps,
    graph: parts.graph,
    graphServer: parts.graphServer,
    sandboxOf: createSandboxOf(io),
    settings: (projectId) => store.settings(projectId),
    launchFor: parts.launchFor,
    baseRef: (job) => baseRefFor(parts, job),
    jobDir: (projectId, jobId) => files.dir(projectId, jobId),
    // The intake may name a job as a dependency: only one of the job's own folder can be built on.
    openItems: (projectId, jobId) => {
      const folder = store.getJob(projectId, jobId)?.folder;
      return store
        .listJobs(projectId)
        .filter((job) => job.id !== jobId && !FINAL_STAGES.has(job.stage) && (folder === undefined || job.folder === folder))
        .map((job) => ({ key: job.item.key, title: job.item.title }));
    },
  });
}

/** One headless run outside any job (Ask the factory), in the project's shell profile and account. */
function runAgentOf(deps: FactoryWiringDeps, parts: Parts, io: FactoryIo): EngineDeps['runAgent'] {
  const runner = agentRunnerOf(deps, parts, io);
  return async (projectId, spec) => {
    const { launch, env } = await parts.launchFor(projectId, spec.cwd);
    return runner({ ...spec, env, launch });
  };
}

/** Whether a provider has no usage to read at all: the reserve cannot hold what it cannot measure. */
const isUnmeasured = (provider: string | undefined): boolean => provider === 'opencode' || (provider === 'codex' && getAuthMode() === 'apikey');

/** The quota reserve holds a stage as a full usage window does (agents/quota-reserve.ts). */
const reserved = (sources: EngineDeps['quota']): EngineDeps['quota'] => ({
  ...sources,
  async check(projectId, provider) {
    const view = await sources.check(projectId, provider);
    return isUnmeasured(provider) ? view : quotaReserve.heldView(view);
  },
});

/** What reads the world: the plan and the issues, the usage window and the preflight of a folder. */
function readersOf(deps: FactoryWiringDeps, parts: Parts, io: FactoryIo, project: ProjectsOf): Pick<EngineDeps, 'sources' | 'quota' | 'preflight'> {
  const { store, github, repoOf: remoteOf } = parts;
  const canSign = createSigningProbe({ git: io.git, home: io.home });
  const stored = { load: (key: string) => store.quotaReading(key), save: (key: string, good: unknown) => store.saveQuotaReading(key, good) };
  return {
    sources: createSources({ readPlan: (id) => deps.projects.planTools().read(id), github, repoOf: remoteOf, settings: (id) => store.settings(id), defaultFolder: project.defaultFolder }),
    quota: reserved(
      createQuotaSources({
        claude: createQuotaGate({
          fetchUsage: io.fetchUsage,
          configDirOf: (id) => configDirOf(deps, id),
          settings: (id) => store.settings(id),
          now: () => io.now().getTime(),
          stored,
        }),
        codex: createCodexQuotaGate({ fetchUsage: io.fetchCodexUsage, authMode: io.codexAuthMode, settings: (id) => store.settings(id), now: () => io.now().getTime(), stored }),
        // OpenRouter's key (its spending limit, the free requests of the day) and the limits a run reports pause OpenCode, and only it.
        opencode: createOpenCodeQuota({ settings: (id) => store.settings(id), pause: parts.opencode.pause, now: () => io.now().getTime() }, parts.limit),
      }),
    ),
    preflight: (projectId, folder) => preflight({ projectId, folder, settings: store.settings(projectId) }, { github, repoOf: remoteOf, defaultBranch: (folder) => parts.gitOps.defaultBranch(folder), findClaude: parts.findClaude, canSign }),
  };
}

/** What the engine shows of the providers other than Claude Code: Codex as last read, OpenCode's program and whether a key is saved. */
function providerStatusOf(parts: Parts): () => ProviderStatus {
  return () => ({ codex: parts.codex.get(), ...parts.opencode.status() });
}

function engineDepsOf(deps: FactoryWiringDeps, parts: Parts, io: FactoryIo, project: ProjectsOf): EngineDeps {
  const run = { store: parts.store, repoOf: parts.repoOf, gitOps: parts.gitOps, launchFor: parts.launchFor, io };
  return {
    store: parts.store,
    files: parts.files,
    stages: stagesOf(deps, parts, io),
    gitOps: parts.gitOps,
    github: parts.github,
    repoOf: parts.repoOf,
    ...readersOf(deps, parts, io, project),
    ...project,
    runGate: createGateRunner(run),
    setupWorktree: createSetup(run),
    takeShots: createShots({ ...run, dirOf: (projectId, jobId) => parts.files.dir(projectId, jobId) }),
    planOps: planOpsOf(deps),
    notify: notifyOf(deps, project.projectName),
    notifyProject: notifyProjectOf(deps, project.projectName),
    emit: (projectId) => deps.emit(CHANNEL, projectId),
    openSession: openSessionOf(deps),
    runAgent: runAgentOf(deps, parts, io),
    providerStatus: providerStatusOf(parts),
    machine: io.machine,
    worktreesRoot: path.join(deps.dataDir, 'factory', 'worktrees'),
    graph: parts.graph,
    ...(deps.queue === undefined ? {} : { queue: deps.queue }),
    now: io.now,
    newId: io.newId,
    log: (message) => deps.log.warn('[factory]', message),
  };
}

/** A change of a project's plan wakes the engine: the autopilot may have new work. */
function followPlans(deps: FactoryWiringDeps, engine: FactoryEngine): void {
  deps.addSink((channel, args) => {
    const [projectId] = args;
    if (channel === 'project-plan-changed' && typeof projectId === 'string') engine.onPlanChanged(projectId);
  });
}

/** The factory over `io`: the tests give it their own. */
export function buildFactory(ipcMain: Pick<IpcMainLike, 'handle'>, deps: FactoryWiringDeps, io: FactoryIo): { start: () => void; stop: () => void } {
  const parts = partsOf(deps, io, () => deps.listProjects().map((project) => project.id));
  const project = projectsOf(deps, io, parts.store);
  const awake = createAwake(io.powerSaveBlocker);
  const engine = createFactoryEngine({ ...engineDepsOf(deps, parts, io, project), onRunning: awake });
  registerFactory(ipcMain, deps.wrappers, () => ({
    engine,
    files: parts.files,
    projectIds: project.projectIds,
    openrouter: { models: parts.opencode.models, setKey: parts.opencode.setKey },
  }));
  followPlans(deps, engine);
  // A paired phone reaches the engine through remote-factory.ts, which checks every field it sends: it does what the tab does.
  const unbind = bindRemoteFactory({ engine, files: parts.files, openrouter: { setKey: parts.opencode.setKey }, projectIds: project.projectIds, projectFolders: project.projectFolders });
  return {
    start: () => {
      // The graphs of worktrees that are gone (an earlier run was cut short) are deleted once, before the engine makes new ones.
      parts.graph.sweep().catch((err: unknown) => deps.log.warn('[factory] code graph sweep', err));
      engine.start();
    },
    stop: () => {
      engine.stop();
      awake(0);
      parts.opencode.stop();
      unbind();
      // Every token of a run dies with the app.
      parts.graphServer.stop().catch((err: unknown) => deps.log.warn('[factory] code graph server stop', err));
    },
  };
}

/** Builds the factory, registers its handlers and returns the two things main.ts runs: `start` at startup, `stop` at quit. */
export function createFactory(ipcMain: Pick<IpcMainLike, 'handle'>, deps: FactoryWiringDeps): { start: () => void; stop: () => void } {
  return buildFactory(ipcMain, deps, REAL_IO);
}
