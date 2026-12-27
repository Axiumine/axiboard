// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where a CLI that is run out of sight for a session starts: the prompt
// improver (prompt-improver.ts) and an install in the background
// (installers/runner.ts). As a session of that folder would (open-terminal.ts):
// the same shell, environment files, project variables and Claude account.
// Moved from main.ts, whose state is read through `get` when it is asked for.
import { homedir } from 'node:os';
import { basename } from 'node:path';
import { turnsFromEntries } from '../prompt-improver';
import type { CliRunContext, CliRunDeps } from './cli-run-context-types';
import { fieldsIn, messageIn } from '../../common/unknown-values';

type Catalog = ReturnType<CliRunDeps['commandCatalog']['forSession']>;
type SessionRowOf = NonNullable<ReturnType<CliRunDeps['getCachedSession']>>;

/** How many messages at the end of the transcript the prompt improver reads first; its turns may be made of more of them, and it asks for twice as many again. */
const FIRST_MESSAGES = 100;

const reason = (err: unknown): string | undefined => messageIn(err);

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
  try {
    found.files = await projects.envFilesFor(projectId, folder);
  } catch (err) {
    log.warn('[cli-run] env files', reason(err));
  }
  try {
    const launch = projects.launchContext(projectId, folder);
    if (launch?.addDirs.length) found.variables = launch.env ?? {};
  } catch (err) {
    log.warn('[cli-run] launch context', reason(err));
  }
  return found;
}

/** The session's commands; a plain terminal has none. */
function catalogOf({ commandCatalog, log }: CliRunDeps, context: ReturnType<CliRunDeps['commandCatalogContext']>): Catalog {
  if (context.isPlainTerminal) return null;
  try {
    return commandCatalog.forSession(context);
  } catch (err) {
    log.warn('[cli-run] catalog', reason(err));
  }
  return null;
}

/** The variables that have a value: a process is started without the others. */
const defined = (env: Record<string, string | undefined>): Record<string, string> => Object.fromEntries(Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined));

/** The session's commands and the version of its CLI. */
function commandsOf(deps: CliRunDeps, context: ReturnType<CliRunDeps['commandCatalogContext']>): Pick<CliRunContext, 'version' | 'entries'> {
  const catalog = catalogOf(deps, context);
  const { session, installed } = fieldsIn(catalog?.version);
  const said = session ?? installed;
  return { version: typeof said === 'string' ? said : '', entries: catalog?.entries ?? [] };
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

/**
 * The entries at the end of a session's transcript that hold `turns` turns of the conversation: an agent that works alone
 * can fill a hundred messages with one turn, and the turns before it, with the user's words, are further back. The first
 * of the turns read may be cut at its start, so one more than wanted is looked for; the whole transcript is the last word.
 */
async function recentEntries(deps: CliRunDeps, row: SessionRowOf, turns: number): Promise<unknown[]> {
  for (let messages = FIRST_MESSAGES; ; messages *= 2) {
    const { entries, complete } = await deps.transcripts.recent(row, messages);
    if (complete || turnsFromEntries(entries, turns + 1).length > turns) return entries;
  }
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
      ...(row ? { readEntries: (turns: number) => recentEntries(deps, row, turns) } : {}),
      launch: { shell: shell.path, extraArgs: shell.args, envFiles: files, accountPrefix: accountPrefix(deps, shell.path, sessionId, projectId) },
      env: defined({ ...deps.cleanPtyEnv, ...Object.fromEntries(Object.entries(variables).filter(([name]) => !deps.isTokenVar(name))) }),
    };
  };
}

Object.assign(module, { exports: { createCliRunContext } }); // module.exports itself would be untyped (`any`)
