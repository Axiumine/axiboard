// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The trials of the agents (agents/trials/), put together with the app. A CLI and a command of a trial start as a
// session of the repository's project would: the same shell, environment files and Claude account.

import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import path from 'node:path';
import type { AgentCli } from '../../../shared/src/agent-profile';
import type { AgentProfiles } from '../agents/service';
import { registerAgentTrials } from '../agents/trials/ipc';
import { repositoryRootOf } from '../checks/repositories';
import { AgentTrials } from '../agents/trials/service';
import type { Place, TrialLaunch, TrialMachine } from '../agents/trials/session';
import { TrialStore } from '../agents/trials/store';
import { run as git } from '../git-exec';
import type { IpcMainLike } from '../ipc/handler-types';
import type { DbModule } from '../main-types';
import { claudeAccountPrefix } from '../shell-profiles';
import { runThroughShell } from '../shell-run';

export interface AgentTrialsWiringDeps extends Pick<TrialMachine, 'newOpencodeId' | 'hideSession' | 'tmpDir' | 'log'> {
  ipcMain: Pick<IpcMainLike, 'handle'>;
  agents: AgentProfiles;
  db: Pick<DbModule, 'database' | 'getProject' | 'listProjectFolders'>;
  userDataDir: string;
  /** How a CLI is started where no session is (app/cli-run-context.ts). */
  contextOf: (sessionId: string, cli: string) => Promise<TrialLaunch>;
  claudeAccounts: { has(id: string): boolean; configDir(id: string): string | null };
  projects: { claudeAccountOf(projectId: string): string | null | undefined; envFilesFor(projectId: string, folder: string): Promise<string[]> };
  isCliEnabled: (cli: string) => boolean;
  notify: (title: string, body: string, target: string) => void;
  onQuit: (stop: () => void) => void;
}

/** The project's account comes first, then the agent's, then the shell's own. */
async function launchFor(deps: AgentTrialsWiringDeps, cli: AgentCli, { projectId, folder, claudeConfigDir }: Place): Promise<TrialLaunch> {
  const { contextOf, claudeAccounts, projects, log } = deps;
  const { launch, env } = await contextOf('agent:trial', cli);
  const account = projects.claudeAccountOf(projectId) || claudeConfigDir;
  const accountPrefix = account && claudeAccounts.has(account) ? claudeAccountPrefix(launch.shell, claudeAccounts.configDir(account)) : launch.accountPrefix;
  const envFiles = await projects.envFilesFor(projectId, folder).catch((error: unknown) => {
    log.error('[agents] the env files of a trial could not be read', error);
    return [];
  });
  return { launch: { ...launch, envFiles, accountPrefix }, env };
}

export function wireAgentTrials(deps: AgentTrialsWiringDeps): AgentTrials {
  const { ipcMain, agents, db, userDataDir, newOpencodeId, hideSession, tmpDir, log, isCliEnabled, notify, onQuit } = deps;
  const root = path.join(userDataDir, 'agent-trials');
  const store = new TrialStore(db.database);
  // What a run of before left behind: its worktrees go (git forgets them at its next prune).
  // Each on its own: a folder that cannot be removed must not leave a run "running" for ever.
  for (const clean of [() => rmSync(root, { recursive: true, force: true }), () => store.failInterrupted()]) {
    try {
      clean();
    } catch (err) {
      log.error('[agents] what the last trials left could not be removed', err);
    }
  }
  const trials = new AgentTrials({
    store,
    db: db.database,
    agents,
    git,
    root,
    machine: { run: runThroughShell, launchFor: (cli, place) => launchFor(deps, cli, place), newOpencodeId, hideSession, tmpDir, log },
    foldersOf(projectId) {
      const project = db.getProject(projectId);
      // Cases and calibrations run in a repository: the project's own folder often is not one.
      const folders = project ? [...new Set([project.root, ...db.listProjectFolders(projectId).map((folder) => folder.path)])] : [];
      return folders.filter((folder) => repositoryRootOf(folder) !== null);
    },
    isCliEnabled,
    notify,
    now: () => new Date().toISOString(),
    newId: () => randomUUID(),
  });
  registerAgentTrials(ipcMain, trials);
  agents.trials = trials;
  onQuit(() => trials.stop());
  return trials;
}
