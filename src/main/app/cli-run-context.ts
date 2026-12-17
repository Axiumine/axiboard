// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where a CLI that is run out of sight for a session starts: the prompt
// improver (prompt-improver.ts) and an install in the background
// (installers/runner.ts). As a session of that folder would (open-terminal.ts):
// the same shell, environment files, project variables and Claude account.
// Moved from main.ts, whose state is read through `get` when it is asked for.
import { homedir } from 'node:os';
import { basename } from 'node:path';
import type { CliRunContext, CliRunDeps } from './cli-run-context-types';

type Catalog = ReturnType<CliRunDeps['commandCatalog']['forSession']>;

/** The messages at the end of the transcript the prompt improver may read; its recent turns are at most 20, each of one or more of them. */
const RECENT_MESSAGES = 100;

const reason = (err: unknown): string => (err as Error).message;

/** The session's Claude account, or the one chosen for its project; nothing to say with only one. */
function accountPrefix(deps: CliRunDeps, shell: string, sessionId: string, projectId: string | null): string {
  const { claudeAccounts } = deps;
  if (claudeAccounts.ids().length < 2) return '';
  const id = deps.ownedSession(sessionId)?.claudeAccount ?? (projectId && deps.projects.claudeAccountOf(projectId));
  return id && claudeAccounts.has(id) ? deps.claudeAccountPrefix(shell, claudeAccounts.configDir(id)) : '';
}

/** The environment files and the variables of the session's project; what cannot be read is left out. */
async function projectEnvironment({ projects, log }: CliRunDeps, projectId: string | null, folder: string): Promise<{ files: string[]; variables: Record<string, string | undefined> }> {
  const found = { files: [] as string[], variables: {} as Record<string, string | undefined> };
  if (!projectId) return found;
  try { found.files = await projects.envFilesFor(projectId, folder); } catch (err) { log.warn('[cli-run] env files', reason(err)); }
  try {
    const launch = projects.launchContext(projectId, folder);
    if (launch?.addDirs.length) found.variables = launch.env ?? {};
  } catch (err) { log.warn('[cli-run] launch context', reason(err)); }
  return found;
}

/** The session's commands; a plain terminal has none. */
function catalogOf({ commandCatalog, log }: CliRunDeps, context: ReturnType<CliRunDeps['commandCatalogContext']>): Catalog {
  if (context.isPlainTerminal) return null;
  try { return commandCatalog.forSession(context); } catch (err) { log.warn('[cli-run] catalog', reason(err)); }
  return null;
}

/** The session's commands and the version of its CLI. */
function commandsOf(deps: CliRunDeps, context: ReturnType<CliRunDeps['commandCatalogContext']>): Pick<CliRunContext, 'version' | 'entries'> {
  const catalog = catalogOf(deps, context);
  const version = catalog?.version as { session?: string; installed?: string } | undefined;
  return { version: version?.session ?? version?.installed ?? '', entries: catalog?.entries ?? [] };
}

/** The shell a session of the folder has. One inside WSL cannot be run out of sight: the computer's own, then. */
function shellOf(deps: CliRunDeps, folder: string): { path: string; args: string[] } {
  const chosen = deps.resolveShell(deps.effectiveShellProfileId(folder));
  const { path, args = [] } = deps.isWslShell(chosen.path) ? deps.resolveShell('auto') : chosen;
  return { path, args: [...args] };
}

/** The id a session has now, what the database has of it, and its project. */
function recordOf(deps: CliRunDeps, sessionId: string) {
  const id = deps.activeSessions.get(sessionId)?.realSessionId ?? sessionId;
  const projectId = deps.getMeta(id)?.projectId ?? deps.getMeta(sessionId)?.projectId ?? null;
  return { row: deps.getCachedSession(id), projectId };
}

function createCliRunContext(get: () => CliRunDeps) {
  /** `hint` is the caller's idea of the session's CLI, for one main does not know yet. */
  return async function contextOf(sessionId: string, hint: string | null): Promise<CliRunContext> {
    const deps = get();
    const context = deps.commandCatalogContext(sessionId, hint);
    const { row, projectId } = recordOf(deps, sessionId);
    const projectPath = context.projectPath ?? homedir();
    const { files, variables } = await projectEnvironment(deps, projectId, projectPath);
    const shell = shellOf(deps, projectPath);
    return {
      runtime: context.runtime,
      isPlainTerminal: context.isPlainTerminal,
      projectPath,
      project: basename(projectPath),
      ...commandsOf(deps, context),
      readEntries: row ? async () => (await deps.transcripts.recent(row, RECENT_MESSAGES)).entries : undefined,
      launch: { shell: shell.path, extraArgs: shell.args, envFiles: files, accountPrefix: accountPrefix(deps, shell.path, sessionId, projectId) },
      env: { ...deps.cleanPtyEnv, ...Object.fromEntries(Object.entries(variables).filter(([name]) => !deps.isTokenVar(name))) } as Record<string, string>,
    };
  };
}

module.exports = { createCliRunContext };
