// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a launch settles once it knows the session starts: the Claude account, the folders Claude is asked to trust, the
// shell, and what is on disk of the session.

import { claudeFolderPath, otherAccountFolder } from '../claude-accounts';
import { fieldOf } from '../../common/unknown-values';
import type { ChosenAccount, ChosenCli, LaunchRequest, LaunchShell, OpenResult, OpenTerminalDeps, Options, StartOptions, TranscriptSnapshot } from './open-terminal-types';

/** What the account of a session is chosen from. */
export type AccountQuestion = LaunchRequest & StartOptions & ChosenCli & { envProjectId: string | null };

type Refused = { refused: OpenResult };

/** The account asked for: this session's, else its project's, else its agent's. */
function requestedAccount({ deps, isClaudeSession, sessionOptions, envProjectId }: AccountQuestion): string | null {
  const own = isClaudeSession && sessionOptions?.claudeConfigDir;
  return own || (envProjectId && deps.projects.claudeAccountOf(envProjectId)) || (isClaudeSession && sessionOptions?.agentClaudeConfigDir) || null;
}

function goneAccount(chosen: string, sessionOptions: Options): string {
  if (sessionOptions?.claudeConfigDir) return `The Claude folder ${chosen} is not known or no longer exists. Choose another account.`;
  if (sessionOptions?.agentClaudeConfigDir === chosen) {
    return `The Claude folder of the agent ${String(sessionOptions.agentStart?.name)}, ${chosen}, is not known or no longer exists. Choose another one in the agent's Settings.`;
  }
  return `The Claude folder of this project, ${chosen}, no longer exists. Choose another one in the project's menu, Claude account…`;
}

/** The account chosen for this session, else for its project; refused when a new one would have to use another. */
function chosenAccount(question: AccountQuestion): { account: string | null } | Refused {
  const { deps, isClaudeSession, isPlainTerminal, startFresh, sessionOptions } = question;
  if (!isClaudeSession && !isPlainTerminal) return { account: null };
  const chosen = requestedAccount(question);
  if (!chosen) return { account: null };
  if (deps.accounts.has(chosen)) return { account: chosen };
  // Never another account in its place: it would use that one's limits.
  if (!isClaudeSession || !startFresh || sessionOptions?.forkFrom) return { account: null };
  return { refused: { ok: false, error: goneAccount(chosen, sessionOptions) } };
}

/** The conversation that goes on, resumed or forked, and the account that keeps it. */
function conversationOf({ deps, sessionId, isClaudeSession, startFresh, sessionOptions }: AccountQuestion): ChosenAccount['conversation'] {
  if (!isClaudeSession || (startFresh && !sessionOptions?.forkFrom)) return null;
  const sourceId = sessionOptions?.forkFrom || sessionId;
  const folder = deps.getCachedSession(sourceId)?.folder;
  if (!folder) return null;
  return { account: deps.accounts.idOfFolder(folder), transcript: ['projects', deps.path.basename(folder), `${sourceId}.jsonl`].join('/') };
}

/**
 * The Claude account, the strongest first: the one chosen for this session,
 * the one chosen for its project, and else what the environment files and
 * the shell say (null: not known before it runs). A conversation that goes
 * on, resumed or forked, stays in the account that keeps it. A
 * CLAUDE_CONFIG_DIR written in preLaunchCmd is part of the command, so it
 * wins over them all.
 */
export function chooseAccount(question: AccountQuestion): ChosenAccount | Refused {
  const chosen = chosenAccount(question);
  if ('refused' in chosen) return chosen;
  const conversation = conversationOf(question);
  const launchAccount = conversation?.account ?? chosen.account;
  const expectedAccount = launchAccount ?? question.deps.accounts.lastUsedIn(question.projectPath);
  return { account: chosen.account, conversation, launchAccount, expectedAccount };
}

/** A value of the options as the text a command or a list takes. */
export const asText = (value: unknown): string => String(value);

/** The folders of an --add-dir list. */
export function addedDirs(addDirs: unknown): string[] {
  if (!addDirs) return [];
  return asText(addDirs)
    .split(',')
    .map((d) => d.trim())
    .filter(Boolean);
}

/**
 * Claude asks about every --add-dir it does not trust, again in every session.
 * Ask once here instead, while someone is at the desktop; a phone or a
 * schedule says it is unattended and gets Claude's own question.
 */
export async function trustAddedDirs(get: () => OpenTerminalDeps, { deps, event }: LaunchRequest, addDirs: unknown): Promise<void> {
  const dirs = addedDirs(addDirs);
  const sender = event?.sender ? deps.BrowserWindow.fromWebContents(event.sender) : null;
  await deps.confirmFolderTrust(sender && !sender.isDestroyed() ? sender : get().mainWindow, dirs);
}

/** The shell of the profile that the settings give the folder. */
export function launchShell({ deps, projectPath }: LaunchRequest, isPlainTerminal: boolean): LaunchShell {
  const effectiveProfileId = deps.effectiveShellProfileId(projectPath);
  // WSL profiles only work for plain terminals — Claude CLI sessions need the
  // Windows shell because session data lives on the Windows filesystem.
  const requestedProfile = deps.resolveShell(effectiveProfileId);
  const shellProfile = deps.isWslShell(requestedProfile.path) && !isPlainTerminal ? deps.resolveShell('auto') : requestedProfile;
  const shell = shellProfile.path;
  const shellExtraArgs = [...(shellProfile.args || [])];
  const isWsl = deps.isWslShell(shell);
  // For WSL, convert Windows path to /mnt/ path and pass via --cd;
  // the spawn cwd must remain a valid Windows path for wsl.exe itself.
  if (isWsl) {
    const wslCwd = deps.windowsToWslPath(projectPath);
    shellExtraArgs.unshift('--cd', wslCwd);
  }
  deps.log.info(`[shell] profile=${shellProfile.id} shell=${shell} args=${JSON.stringify(shellExtraArgs)}`);
  return { shell, shellExtraArgs, isWsl };
}

/** The slug in the head of a session's transcript (for plan-accept detection). */
function slugIn(deps: OpenTerminalDeps, jsonlPath: string): unknown {
  try {
    const head = deps.readHead(jsonlPath, 8192);
    for (const line of head.split('\n').filter(Boolean)) {
      const slug = fieldOf(JSON.parse(line), 'slug');
      if (slug) return slug;
    }
  } catch {
    // No transcript, or a line cut by the read: no slug.
  }
  return null;
}

/**
 * Snapshot existing .jsonl files before spawning (for new session + fork/plan detection)
 * in the folder of the account it should have; the one it turns out to
 * have is looked at again once Claude runs (claude-account-watch.ts).
 */
export function transcriptSnapshot(request: LaunchRequest, options: StartOptions, { expectedAccount }: ChosenAccount): TranscriptSnapshot {
  const { deps, sessionId, projectPath } = request;
  const { cachedSession, startFresh } = options;
  const { accounts, fs, path, PROJECTS_DIR } = deps;
  const projectFolder = otherAccountFolder(!startFresh ? cachedSession?.folder : null) || accounts.folderKey(expectedAccount, deps.encodeProjectPath(projectPath));
  const claudeProjectDir = claudeFolderPath(PROJECTS_DIR, projectFolder);
  let knownJsonlFiles = new Set<string>();
  if (fs.existsSync(claudeProjectDir)) {
    try {
      knownJsonlFiles = new Set(fs.readdirSync(claudeProjectDir).filter((f) => f.endsWith('.jsonl')));
    } catch {
      // A folder that cannot be listed: nothing is known.
    }
  }
  const sessionSlug = startFresh ? null : slugIn(deps, path.join(claudeProjectDir, sessionId + '.jsonl'));
  return { projectFolder, knownJsonlFiles, sessionSlug };
}

/** The same for a session that is not Claude's: nothing of it is on disk for these. */
export function noTranscript(): TranscriptSnapshot {
  return { projectFolder: null, knownJsonlFiles: new Set<string>(), sessionSlug: null };
}

/** The id the CLI is started on. */
export function launchIdOf({ harness }: ChosenCli, { startFresh }: StartOptions, sessionId: string): string {
  // A CLI that takes an id it did not make (OpenCode) is started on one in its
  // own format. The session stays under the id the caller knows until the CLI
  // records it, and is then re-keyed onto this one (resolvePendingLaunches).
  return startFresh && harness?.newSessionId ? harness.newSessionId() : sessionId;
}

/** Whether the desktop is asked to trust the folders of these options. */
export function asksTrust({ isClaudeSession }: ChosenCli, sessionOptions: Options): boolean {
  return isClaudeSession && !!sessionOptions?.addDirs && !sessionOptions.unattended;
}

/**
 * Whether the trust of the project's attached folders is recorded again: another
 * session or a schedule starts this one, so nobody answers Claude there. A
 * session's start says so from main (remote-launch.ts), a schedule that came due
 * from the window. A phone's start gets Claude's own question.
 */
export function renewsTrust({ isClaudeSession }: ChosenCli, { event }: LaunchRequest, sessionOptions: Options): boolean {
  if (!isClaudeSession) return false;
  return !!sessionOptions?.renewTrust || !!(event?.sender && sessionOptions?.unattended && sessionOptions.scheduleId);
}
