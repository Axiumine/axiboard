// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The software factory, put together from what main.ts has (its database, projects, notification centre, session launcher
// and shell helpers) and the outside world it reaches (git, gh, the usage endpoint, the shell). Builds the store, the job
// files, the runners and the engine, registers what the Factory tab asks (factory/ipc.ts), tells the engine when a plan
// changes, and gives back what main.ts starts and stops.
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import type { PlanOp } from '../plan-store';
import { FINAL_STAGES } from '../../common/factory/transitions';
import type { FactoryJob } from '../../common/factory/types';
import { findBinary } from '../find-binary';
import { baseRefFor } from '../factory/engine-core';
import { createFactoryEngine } from '../factory/engine';
import type { EngineDeps, FactoryEngine } from '../factory/engine-types';
import { createGitOps } from '../factory/git-ops';
import { runGit } from '../factory/git-run';
import { createGithub } from '../factory/github';
import { systemMachine } from '../factory/machine';
import { registerFactory } from '../factory/ipc';
import { createJobFiles } from '../factory/job-files';
import { preflight } from '../factory/preflight';
import { createSigningProbe, ownRepoOf } from '../factory/preflight-probes';
import { createQuotaGate } from '../factory/quota';
import { createSources } from '../factory/sources';
import { createStageRunner } from '../factory/stages';
import { FactoryStore } from '../factory/store';
import { runClaudeStage } from '../factory/claude-runner';
import { appRoot } from '../app-paths';
import type { IpcMainLike } from '../ipc/handler-types';
import { repoArg, run as runGh, targetFor } from '../pull-requests';
import { bindRemoteFactory } from '../remote-factory';
import { runThroughShell } from '../shell-run';
import { claudeUsage } from '../usage-cache';
import { appendLog, configDirOf, createClaudeFinder, createGateRunner, createLaunchFor, createSetup } from './factory-launch';
import type { FactoryIo, FactoryWiringDeps } from './factory-wiring-types';

const CHANNEL = 'factory-changed';

/** The outside world, as the app has it. */
const REAL_IO: FactoryIo = {
  git: runGit,
  gh: runGh,
  targetFor,
  repoArg,
  // The status bar's cache (usage-cache.ts): the endpoint is asked once for each account every minute, whoever asks.
  fetchUsage: claudeUsage.raw,
  machine: systemMachine,
  runShell: runThroughShell,
  findBinary,
  env: process.env,
  home: os.homedir(),
  now: () => new Date(),
  newId: randomUUID,
};

/** owner/repo of the folder's GitHub remote, null without one. */
async function repoOf(io: FactoryIo, folder: string): Promise<string | null> {
  const { target } = await io.targetFor(folder);
  return target === undefined ? null : io.repoArg(target);
}

/** The projects as the engine asks about them. */
type ProjectsOf = Pick<EngineDeps, 'projectIds' | 'projectName' | 'defaultFolder' | 'projectFolders'>;

/** The paths of the project's git folders; none when they cannot be read. */
function gitFolders(deps: FactoryWiringDeps, projectId: string): string[] {
  try {
    return deps.projects.projectGitFolders(projectId).map((folder) => folder.path);
  } catch {
    return [];
  }
}

function projectsOf(deps: FactoryWiringDeps, store: FactoryStore): ProjectsOf {
  return {
    projectIds: () => deps.listProjects().map((project) => project.id),
    projectName: (projectId) => deps.listProjects().find((project) => project.id === projectId)?.name ?? null,
    // Never asked: the user's own choice when there is one, else the project folder when it is a repository (projectGitFolders
    // lists it first), else the first git folder.
    defaultFolder(projectId) {
      const chosen = store.settings(projectId).defaultFolder;
      if (chosen !== undefined && chosen !== '') return chosen;
      return gitFolders(deps, projectId)[0] ?? null;
    },
    projectFolders: (projectId) => gitFolders(deps, projectId),
  };
}

/** What the factory tells the user, through the notification centre, as an agent's notification. */
function notifyOf(deps: FactoryWiringDeps, projectName: (projectId: string) => string | null): EngineDeps['notify'] {
  return (projectId, job, _kind, text) => {
    const answer = deps.notifications.send(job.builderSessionId ?? `factory-${job.id}`, {
      kind: 'agent',
      title: `Factory: ${projectName(projectId) ?? projectId}`,
      body: text,
    });
    if ('error' in answer) deps.log.warn('[factory] notification', answer.error);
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

/** The ops of the plan the engine makes (it ticks items off), as the factory. */
function planOpsOf(deps: FactoryWiringDeps): EngineDeps['planOps'] {
  return (projectId, ops) => {
    const result = deps.projects.planTools().applyOps(projectId, ops as PlanOp[], 'factory');
    return result.ok ? { ok: true } : { error: result.error };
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
}

function partsOf(deps: FactoryWiringDeps, io: FactoryIo): Parts {
  return {
    store: new FactoryStore(deps.db, { now: io.now }),
    files: createJobFiles(path.join(deps.dataDir, 'factory', 'jobs')),
    gitOps: createGitOps(io.git),
    github: createGithub(io.gh),
    repoOf: (folder) => repoOf(io, folder),
    launchFor: createLaunchFor(deps),
    findClaude: createClaudeFinder(io),
  };
}

/** The runner of the stages: `claude` through the user's shell, in the folders and worktrees of the jobs. */
function stagesOf(parts: Parts, io: FactoryIo): EngineDeps['stages'] {
  const { store, files } = parts;
  return createStageRunner({
    files,
    runClaude: (spec) => runClaudeStage(spec, { run: io.runShell, binary: parts.findClaude() ?? 'claude', appendLog }),
    gitOps: parts.gitOps,
    settings: (projectId) => store.settings(projectId),
    launchFor: parts.launchFor,
    baseRef: (job) => baseRefFor(parts, job),
    jobDir: (projectId, jobId) => files.dir(projectId, jobId),
    openItems: (projectId, jobId) =>
      store
        .listJobs(projectId)
        .filter((job) => job.id !== jobId && !FINAL_STAGES.has(job.stage))
        .map((job) => ({ key: job.item.key, title: job.item.title })),
  });
}

/** One headless run outside any job (Ask the factory), in the project's shell profile and account. */
function runClaudeOf(parts: Parts, io: FactoryIo): EngineDeps['runClaude'] {
  return async (projectId, spec) => {
    const { launch, env } = await parts.launchFor(projectId, spec.cwd);
    return runClaudeStage({ ...spec, env, launch }, { run: io.runShell, binary: parts.findClaude() ?? 'claude', appendLog });
  };
}

/** What reads the world: the plan and the issues, the usage window and the preflight of a folder. */
function readersOf(deps: FactoryWiringDeps, parts: Parts, io: FactoryIo, project: ProjectsOf): Pick<EngineDeps, 'sources' | 'quota' | 'preflight'> {
  const { store, github, repoOf: remoteOf } = parts;
  const canSign = createSigningProbe({ git: io.git, home: io.home });
  return {
    sources: createSources({ readPlan: (id) => deps.projects.planTools().read(id), github, repoOf: remoteOf, settings: (id) => store.settings(id), defaultFolder: project.defaultFolder }),
    quota: createQuotaGate({
      fetchUsage: io.fetchUsage,
      configDirOf: (id) => configDirOf(deps, id),
      settings: (id) => store.settings(id),
      now: () => io.now().getTime(),
      stored: { load: (key) => store.quotaReading(key), save: (key, good) => store.saveQuotaReading(key, good) },
    }),
    preflight: (projectId, folder) => preflight({ projectId, folder, settings: store.settings(projectId) }, { github, repoOf: remoteOf, defaultBranch: (folder) => parts.gitOps.defaultBranch(folder), findClaude: parts.findClaude, canSign, ownRepo: ownRepoOf(appRoot) }),
  };
}

function engineDepsOf(deps: FactoryWiringDeps, parts: Parts, io: FactoryIo, project: ProjectsOf): EngineDeps {
  const run = { store: parts.store, repoOf: parts.repoOf, gitOps: parts.gitOps, launchFor: parts.launchFor, io };
  return {
    store: parts.store,
    files: parts.files,
    stages: stagesOf(parts, io),
    gitOps: parts.gitOps,
    github: parts.github,
    repoOf: parts.repoOf,
    ...readersOf(deps, parts, io, project),
    ...project,
    runGate: createGateRunner(run),
    setupWorktree: createSetup(run),
    planOps: planOpsOf(deps),
    notify: notifyOf(deps, project.projectName),
    emit: (projectId) => deps.emit(CHANNEL, projectId),
    openSession: openSessionOf(deps),
    runClaude: runClaudeOf(parts, io),
    machine: io.machine,
    worktreesRoot: path.join(deps.dataDir, 'factory', 'worktrees'),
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
  const parts = partsOf(deps, io);
  const project = projectsOf(deps, parts.store);
  const engine = createFactoryEngine(engineDepsOf(deps, parts, io, project));
  registerFactory(ipcMain, deps.wrappers, () => ({ engine, files: parts.files, projectIds: project.projectIds }));
  followPlans(deps, engine);
  // A paired phone reaches the engine through remote-factory.ts, which allows it only a part of what the tab does.
  const unbind = bindRemoteFactory({ engine, projectIds: project.projectIds });
  return {
    start: () => engine.start(),
    stop: () => {
      engine.stop();
      unbind();
    },
  };
}

/** Builds the factory, registers its handlers and returns the two things main.ts runs: `start` at startup, `stop` at quit. */
export function createFactory(ipcMain: Pick<IpcMainLike, 'handle'>, deps: FactoryWiringDeps): { start: () => void; stop: () => void } {
  return buildFactory(ipcMain, deps, REAL_IO);
}
