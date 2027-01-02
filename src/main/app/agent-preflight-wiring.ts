// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The check before an agent's session starts (agents/preflight.ts), put together from what main.ts has: the accounts, the
// shell and the settings of the folder, the locators of the CLIs, and the usage the status bar reads too.

import fs from 'node:fs';
import os from 'node:os';
import type { AgentProfile } from '../../../shared/src/agent-profile';
import { fieldsOf, isList } from '../../common/unknown-values';
import { createAgentBilling } from '../agents/billing';
import { registerAgentPreflight } from '../agents/ipc-preflight';
import { createAgentStartCheck, type AgentStartCheck, type PreflightDeps, type PreflightFolder } from '../agents/preflight';
import type { ClaudeAccounts } from '../claude-accounts';
import { getAuthMode } from '../codex-auth';
import { findBinary } from '../find-binary';
import { agentPresence, type Agent } from '../installation/agents';
import type { IpcMainLike } from '../ipc/handler-types';
import { createLaunchQuota } from '../launch-quota';
import { buildPtyEnv } from '../pty-env';
import { isWslShell, resolveShell } from '../shell-profiles';
import { runThroughShell } from '../shell-run';
import { claudeUsage, codexUsage } from '../usage-cache';
import { createClaudeFinder, createCodexFinder } from './factory-launch';
import { findOpenCode } from './factory-opencode';

interface AgentPreflightWiringDeps {
  ipcMain: Pick<IpcMainLike, 'handle'>;
  profile: (id: string) => AgentProfile | null;
  claudeAccounts: Pick<ClaudeAccounts, 'has' | 'label' | 'list' | 'lastUsedIn' | 'configDir' | 'configFile' | 'settingsFile'>;
  projects: { claudeAccountOf: (projectId: string) => string | null; envFilesFor: (projectId: string, folder: string) => Promise<string[]> };
  /** The settings that apply in a folder, or the global ones. */
  effectiveSettings: (projectPath: string) => unknown;
  isCliEnabled: (cli: string) => boolean;
  /** The Codex harness (harnesses/codex.ts), for the models it lists. */
  codexHarness: () => unknown;
}

/** The shell a session of the folder starts in: one inside WSL is for plain terminals alone (open-terminal-plan.ts). */
function shellOf({ effectiveSettings }: AgentPreflightWiringDeps, projectPath: string): { path: string; args: string[]; isWsl: boolean } {
  const profile = fieldsOf(effectiveSettings(projectPath)).shellProfile;
  const chosen = resolveShell(typeof profile === 'string' ? profile : 'auto');
  const { path, args = [] } = isWslShell(chosen.path) ? resolveShell('auto') : chosen;
  return { path, args: [...args], isWsl: isWslShell(path) };
}

/** Whether a local.sh may do something. The one every project is made with has comments and blank lines only. */
function runsSomething(file: string): boolean {
  try {
    return fs
      .readFileSync(file, 'utf8')
      .split('\n')
      .some((line) => !/^\s*(#|$)/.test(line));
  } catch {
    return true;
  }
}

async function folderOf(deps: AgentPreflightWiringDeps, projectId: string | null, projectPath: string): Promise<PreflightFolder> {
  const { preLaunchCmd } = fieldsOf(deps.effectiveSettings(projectPath));
  const envFiles = projectId ? await deps.projects.envFilesFor(projectId, projectPath).catch(() => []) : [];
  return {
    projectAccount: projectId ? deps.projects.claudeAccountOf(projectId) : null,
    envFiles: envFiles.filter(runsSomething),
    hasPreLaunch: typeof preLaunchCmd === 'string' && preLaunchCmd.trim() !== '',
    shell: shellOf(deps, projectPath).path,
  };
}

function presenceOf(deps: AgentPreflightWiringDeps, env: Record<string, string | undefined>): PreflightDeps['presence'] {
  const io = { findBinary, env: process.env, home: os.homedir() };
  const finders: Record<Agent, () => string | null> = { claude: createClaudeFinder(io), codex: createCodexFinder(io), opencode: () => findOpenCode(io) };
  const computer = { platform: process.platform, arch: process.arch, home: io.home };
  return (cli, projectPath) => agentPresence(cli, { computer, env, run: runThroughShell, shell: () => shellOf(deps, projectPath), find: (one) => finders[one]() });
}

const isReader = (value: unknown): value is () => unknown => typeof value === 'function';

function effortsOf(harness: unknown, model: string): readonly string[] | null {
  const { readModelCatalog } = fieldsOf(harness);
  const models = isReader(readModelCatalog) ? readModelCatalog() : [];
  const found = (isList(models) ? models : []).map(fieldsOf).find((one) => one.slug === model);
  return found && isList(found.efforts) ? found.efforts.filter((effort) => typeof effort === 'string') : null;
}

export function createAgentPreflight(deps: AgentPreflightWiringDeps): AgentStartCheck {
  const { claudeAccounts: accounts, projects } = deps;
  const env = buildPtyEnv(process.env);
  const preflight = createAgentStartCheck({
    profile: deps.profile,
    isCliEnabled: deps.isCliEnabled,
    presence: presenceOf(deps, env),
    folderExists: (folder) => fs.existsSync(folder),
    folder: (projectId, projectPath) => folderOf(deps, projectId, projectPath),
    accounts: {
      has: (id) => accounts.has(id),
      label: (id) => accounts.label(id),
      signedIn: (id) => accounts.list().some((account) => account.id === id && account.signedIn),
      lastUsedIn: (folder) => accounts.lastUsedIn(folder),
    },
    billing: createAgentBilling({ env, accounts, codexAuthMode: getAuthMode }),
    // A start does not wait for a CLI to answer: what was read last, while a new answer is read for the next one.
    usage: createLaunchQuota({ claudeUsage: claudeUsage.latest, codexUsage: codexUsage.latest, codexAuthMode: getAuthMode, accounts, claudeAccountOf: (id) => projects.claudeAccountOf(id), now: () => Date.now() }),
    codexAuthMode: getAuthMode,
    codexEfforts: (model) => effortsOf(deps.codexHarness(), model),
    home: os.homedir(),
  });
  registerAgentPreflight(deps.ipcMain, preflight);
  return preflight;
}
