// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The types of factory-wiring.ts: what main.ts hands over (its own state, by name) and the outside world the factory
// reaches through (git, gh, the usage endpoint, the shell), which the tests replace.
import type Database from 'better-sqlite3';
import type { PowerSaveBlocker } from 'electron';
import type { Sink } from '../broadcast';
import type { ClaudeAccounts } from '../claude-accounts';
import type { MachineReading } from '../factory/engine-types';
import type { SecretBox } from '../secret-box';
import type { GitOutput } from '../factory/git-run';
import type { GraphDeps } from '../factory/graph';
import type { GraphServerDeps } from '../factory/graph-server';
import type { FactoryQueue } from '../merge-queue/engine';
import type { ModelsDeps } from '../factory/openrouter-models';
import type { createGithub } from '../factory/github';
import type { Wrappers } from '../ipc/handler-types';
import type { NotificationCenterLike } from '../notification-center-types';
import type * as Projects from '../projects';
import type { targetFor, repoArg } from '../pull-requests';
import type { createSessionLauncher } from '../remote-launch';
import type * as ShellProfiles from '../shell-profiles';
import type { ShellResult, ShellRun } from '../shell-run';

/** What main.ts has when the factory is built; it is read when the factory runs, never before. */
export interface FactoryWiringDeps {
  /** The app's data folder: the factory keeps its job files and worktrees under `factory/`. */
  dataDir: string;
  db: Database.Database;
  listProjects: () => { id: string; name: string }[];
  log: { warn: (...args: unknown[]) => void };
  emit: (channel: string, ...args: unknown[]) => void;
  addSink: (sink: Sink) => unknown;
  wrappers: Pick<Wrappers, 'guarded'>;
  projects: Pick<
    typeof Projects,
    'planTools' | 'projectGitFolders' | 'claudeAccountOf' | 'envFilesFor' | 'launchContext'
  >;
  claudeAccounts: Pick<ClaudeAccounts, 'ids' | 'has' | 'configDir'>;
  /** The notification centre: `send` is what an agent's notify_user calls. */
  notifications: Pick<NotificationCenterLike, 'send'>;
  sessionLauncher: Pick<ReturnType<typeof createSessionLauncher>, 'launch'>;
  shell: Pick<typeof ShellProfiles, 'resolveShell' | 'isWslShell' | 'claudeAccountPrefix'> & {
    effectiveShellProfileId: (folder: string) => string;
  };
  /** The environment of a session's terminal (main.ts cleanPtyEnv). */
  cleanPtyEnv: Record<string, string | undefined>;
  isTokenVar: (name: string) => boolean;
  /** The app's settings (db.getSetting, db.setSetting): the OpenRouter key is kept in them, encrypted. */
  getSetting: (key: string) => unknown;
  setSetting: (key: string, value: unknown) => void;
  /** The app's one session with codebase-memory-mcp (cbm-client.ts): the factory asks it for the graphs of its worktrees, and the graph server for what the runs read. */
  cbm: { call: GraphDeps['client']['call']; request: GraphServerDeps['cbm']['request']; refresh: () => { path: string; ok: boolean } | null };
  /** merge-queue/service.ts: a job of a repository whose queue is on lands through it. */
  queue?: FactoryQueue;
  /** knowledge.ts: the name and the state of the graph the Node Knowledge tab keeps for a folder. */
  knowledge: { settingsFor: (projectId: string) => { names: Partial<Record<string, string>>; indexed: Partial<Record<string, true>> } };
}

/** What the factory reaches outside the process through. */
export interface FactoryIo {
  git: (args: string[], cwd: string) => Promise<GitOutput>;
  /** pull-requests.ts run. */
  gh: Parameters<typeof createGithub>[0];
  targetFor: typeof targetFor;
  repoArg: typeof repoArg;
  /** claude-auth.ts fetchUsage. */
  fetchUsage: (configDir: string | null) => Promise<unknown>;
  /** codex-auth.ts fetchUsage: the usage of the ChatGPT account Codex is logged in with (null when it cannot be read). */
  fetchCodexUsage: () => Promise<unknown>;
  /** codex-auth.ts getAuthMode: how Codex is logged in. */
  codexAuthMode: () => 'chatgpt' | 'apikey' | null;
  /** The folder Codex keeps its login and its sessions in (codex-auth.ts codexHome). */
  codexHome: () => string;
  /** process.platform: Codex runs stages on macOS only for now. */
  platform: string;
  /** The load and the free memory of the computer (factory/machine.ts). */
  machine: () => MachineReading;
  /** low-priority.ts runAtLowPriority. */
  runShell: (spec: ShellRun) => Promise<ShellResult>;
  findBinary: (name: string, options: { pathEnv: string }) => string | null;
  /** The variables of this process (PATH tells where `claude` is). */
  env: NodeJS.ProcessEnv;
  home: string;
  now: () => Date;
  newId: () => string;
  /** The global fetch: OpenRouter's model list and the quota of its key. */
  fetch: ModelsDeps['fetch'];
  /** The app's secret box, got when it is first used (app-secrets.ts: a lazy require of electron). */
  secrets: () => SecretBox;
  /** What keeps the computer awake (factory-awake.ts: a lazy require of electron). */
  powerSaveBlocker: () => Pick<PowerSaveBlocker, 'start' | 'stop'>;
  /** What the code graph asks of the disk. */
  statfs: GraphDeps['statfs'];
  exists: GraphDeps['exists'];
  realpath: GraphDeps['realpath'];
  sleep: GraphDeps['sleep'];
}
