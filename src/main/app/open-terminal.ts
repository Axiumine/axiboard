// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session's launch: open-terminal, the handler a window, a phone, a schedule and another session start or reattach a
// session through, and the session's PTY, in herdr-core or in node-pty. Moved from main.js unchanged. main.js's state
// is read through `get` when a session starts: once when a launch begins, and again for main.js's lets that a launch
// reads after it waited (the main window and the tools' server). main.js keeps a spawnSessionPty function that hands
// over to this one, so a test may still replace it on its vm, and register() is called where main.js registered the
// handler.

import { claudeFolderPath, otherAccountFolder } from '../claude-accounts';
import type { ClaudeAccounts } from '../claude-accounts';
import type * as FsModule from 'fs';
import type * as NodePty from 'node-pty';
import type * as OsModule from 'os';
import type * as PathModule from 'path';
import type { HcPty } from '../hc-engine'; import type { PlanChoice } from '../opencode-tools'; import type { SessionTools } from '../main-types';
import type * as SessionLaunchModule from '../session-launch';
import type * as ShellProfilesModule from '../shell-profiles';
import type { TerminalActivity } from '../terminal-activity';
import { launchEngineOf } from './session-launches'; import { optionsToStart } from './open-terminal-launch'; import { fieldOf, messageIn, saidBy, present } from '../../common/unknown-values'; import { postCreatePrefix } from '../worktree-setup';

/** What a session's PTY is started with: node-pty's options, of which herdr-core takes the size, the folder and the environment. */
export interface SessionPtyOptions {
  name?: string;
  cols: number;
  rows: number;
  cwd: string;
  env: Record<string, string | undefined>;
}

export interface SpawnSessionPtyDeps {
  hcEngine: { spawn(file: string, args: string[], options: object): HcPty } | null; // takes what hc-engine.ts's spawn reads
  pty: { spawn(file: string, args: string[] | string, options: NodePty.IPtyForkOptions): NodePty.IPty };
  began: (pid: number, labels: Record<string, unknown>) => void; // low-priority.ts; herdr-core's engine tells of its own programs
}

export function createSpawnSessionPty(get: () => SpawnSessionPtyDeps) {
  /** A session's PTY: in herdr-core when it runs, else node-pty. `labels` let a later start find it. */
  function spawnSessionPty(file: string, args: string[], options: SessionPtyOptions, labels: Record<string, unknown>, privateToken?: string): HcPty | NodePty.IPty {
    const { hcEngine, pty, began } = get();
    if (hcEngine) return hcEngine.spawn(file, args, { cwd: options.cwd, env: options.env, cols: options.cols, rows: options.rows, labels, privateToken });
    const own = pty.spawn(file, args, options);
    began(own.pid, labels);
    return own;
  }
  return { spawnSessionPty };
}

/** What a window, a phone, a schedule or another session asks of a launch; only what open-terminal reads. */
interface LaunchOptions {
  type?: string;
  resumeExisting?: boolean;
  runtime?: string;
  projectId?: string | null;
  trackId?: string | null;
  forkFrom?: string | null;
  /** The Claude account of this session alone: an id of claude-accounts.ts. */
  claudeConfigDir?: string;
  addDirs?: string;
  worktree?: unknown;
  worktreeName?: unknown;
  customArgs?: unknown;
  preLaunchCmd?: unknown;
  unattended?: boolean;
  mcpEmulation?: boolean;
  opencodeModel?: string;
  opencodeEffort?: string;
  planItem?: { itemText?: string; file?: string } | null;
  scheduleId?: string | null;
  [option: string]: unknown;
}

/** The CLI that drives a session (harnesses/), as a launch uses it. */
interface LaunchHarness {
  id: string;
  label: string;
  binary: string;
  canFork?: boolean;
  buildLaunchArgs?(input: LaunchInput): string[];
  newSessionId?(): string;
  launchEnv?(sessionId: string): Record<string, string>;
  needsIdDetection?(launch: { isNew: boolean; options?: LaunchOptions | null }): boolean;
  originatorTag?(sessionId: string): string | null;
}

interface LaunchInput {
  sessionId: string;
  isNew: boolean;
  options?: LaunchOptions | null;
  settings?: unknown;
}

/** A session's PTY, from node-pty or herdr-core; herdr-core's can be given labels after the start. */
interface SessionPty {
  relabel?(labels: Record<string, unknown>): void;
  pid?: number | null; kill(): void;
}

interface McpServer {
  port: number;
  /** Its key in the IDE bridge, which herdr-core keeps in the session's labels. */
  key: string;
}

/** Axiboard's tools for a session (giveTools in main.js). */
interface GivenTools {
  tools: SessionTools;
  options?: Record<string, unknown>;
  env: Record<string, string> | undefined;
  token?: string;
  proxyBypass?: string;
}

/** The code graph's MCP server for a session (knowledge.js sessionLaunch). */
interface GraphLaunch {
  claudeServers?: Record<string, unknown>;
  mcpConfig?: unknown;
  mcpServers?: unknown[];
  opencodeServer?: unknown;
}

/** A model or effort OpenCode's service refused (opencode-tools.js checkChoice). */
type Refusal = { error: string }; const isRefusal = (choice: PlanChoice | Refusal | null): choice is Refusal => choice !== null && 'error' in choice && !!choice.error;

/** How an OpenCode session starts (opencode-tools.js plan). */
interface OpencodeLaunch {
  error?: string | null;
  script?: string | null;
}

/** A session open in the app, as a launch makes it. */
export interface LaunchedSession {
  pty: SessionPty;
  rendererAttached: boolean;
  exited: boolean;
  outputBuffer: string[];
  outputBufferSize: number;
  altScreen: boolean;
  projectPath: string;
  firstResize: boolean;
  projectFolder: string | null;
  knownJsonlFiles: Set<string>;
  sessionSlug: unknown;
  isPlainTerminal: boolean;
  runtime: string | null;
  forkFrom: string | null;
  launchAddDirs: string[];
  activity: TerminalActivity | null;
  projectId: string | null;
  trackId: string | null;
  pendingLaunch: { tag: string | null; forkFrom: string | null; projectPath: string; spawnedAt: number } | null;
  mcpServer: McpServer | null;
  _openedAt: number;
  tools: GivenTools['tools'] | null;
  launchedAs: string;
  realSessionId?: string;
  /** The Claude account it was started for, when Axiboard chose it (claude-account-watch.ts). */
  launchAccount?: string | null;
}

type OpenResult = { ok: boolean; error?: unknown; reattached?: boolean; mcpActive?: boolean; [field: string]: unknown };

interface IpcEvent {
  sender?: unknown;
}

interface Log {
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void; debug(...args: unknown[]): void;
}

export interface OpenTerminalDeps {
  withoutWindowLaunch(event: unknown, sessionOptions: LaunchOptions | null | undefined): LaunchOptions | null | undefined;
  withForkProject(sessionOptions: LaunchOptions | null | undefined, isPlainTerminal: boolean): LaunchOptions | null | undefined;
  reattachSession(sessionId: string, session: LaunchedSession, sender: unknown): OpenResult;
  launchedSessionError(sessionOptions: LaunchOptions | null | undefined): string | null;
  launchedSessionSettings(harnessId: string, sessionOptions: LaunchOptions | null | undefined, projectPath: string, sessionId: string): unknown;
  guardAgain: (shell: string, sessionOptions: LaunchOptions | null | undefined, sessionId: string, settings: unknown) => string;
  recordLaunchLink(sessionId: string, launch: { startFresh: boolean; isPlainTerminal: boolean; sessionOptions?: LaunchOptions | null; asked?: LaunchOptions | null; engine?: 'hc' | 'inside' }): void;
  endFailedStart(sessionId: string, session: LaunchedSession, error: unknown): OpenResult;
  mainWindow: unknown;
  sessionsReady: PromiseLike<unknown> | null;
  sessionControlReady: PromiseLike<unknown> | null;
  shouldBlockArchivedSession: typeof SessionLaunchModule.shouldBlockArchivedSession;
  shouldStartFresh: typeof SessionLaunchModule.shouldStartFresh;
  findOpenSession: typeof SessionLaunchModule.findOpenSession;
  getMeta(sessionId: string): { archived?: unknown; projectId?: string | null; trackId?: string | null } | null | undefined;
  getCachedSession(sessionId: string): { runtime?: string | null; folder?: string | null } | null | undefined;
  /** The Claude accounts (claude-accounts.ts), and what finds out a session's (claude-account-watch.ts). */
  accounts: ClaudeAccounts;
  accountWatch: { watch(session: LaunchedSession): void };
  claudeAccountPrefix: typeof ShellProfilesModule.claudeAccountPrefix;
  claudeConversationPrefix: typeof ShellProfilesModule.claudeConversationPrefix;
  activeSessions: Map<string, LaunchedSession>;
  projects: {
    launchContext(projectId: string, projectPath: string): { addDirs: string[]; env: Record<string, string | undefined>; worktree?: unknown } | null;
    mergeAddDirs(current: unknown, addDirs: string[]): string;
    envFilesFor(projectId: string, projectPath: string): Promise<string[]>;
    /** The Claude account chosen for the project, or null. */
    claudeAccountOf(projectId: string): string | null;
    recordLaunchAssignment(sessionId: string, sessionOptions: LaunchOptions): { projectId: string; trackId: string | null } | null;
    recordPlanLink(projectId: string, link: { kind: string | undefined; itemText: string; sessionId: string; linkKind: string }): unknown;
    recordScheduleRun(scheduleId: string, sessionId: string): unknown;
  };
  DEFAULT_HARNESS: string;
  getHarness(id: string): LaunchHarness;
  BrowserWindow: { fromWebContents(contents: unknown): { isDestroyed(): boolean } | null };
  confirmFolderTrust(win: unknown, dirs: string[]): Promise<unknown>;
  effectiveShellProfileId(projectPath: string): string | null;
  resolveShell: typeof ShellProfilesModule.resolveShell;
  isWslShell: typeof ShellProfilesModule.isWslShell;
  windowsToWslPath: typeof ShellProfilesModule.windowsToWslPath;
  shellArgs: typeof ShellProfilesModule.shellArgs;
  quoteArgvForShell: typeof ShellProfilesModule.quoteArgvForShell;
  envSourcePrefix: typeof ShellProfilesModule.envSourcePrefix;
  loopbackProxyPrefix: typeof ShellProfilesModule.loopbackProxyPrefix;
  shellEnv: { ensureAccountFile(dir: string, text: string): string; terminalEnvLaunch(shell: string, files: string[], options: { wrapperDir: string; env: Record<string, string | undefined>; args: string[] }): { args: string[]; env: Record<string, string | undefined>; files: string[] } };
  shellEnvWrapperDir(): string;
  encodeProjectPath(projectPath: string): string;
  readHead(filePath: string, maxBytes: number): string;
  path: typeof PathModule;
  fs: Pick<typeof FsModule, 'existsSync' | 'readdirSync'>;
  os: Pick<typeof OsModule, 'homedir'>;
  process: { platform: string };
  PROJECTS_DIR: string;
  cleanPtyEnv: Record<string, string | undefined>;
  CLIS_WITH_TOOLS: Set<string>;
  giveTools(sessionId: string, input: { harnessId: string; projectPath: string; graph: GraphLaunch; launch?: unknown }): GivenTools | null;
  endTools(tools: GivenTools['tools'] | undefined): void;
  isTokenVar(name: string): boolean;
  withoutToken(text: unknown, token?: string | null): string;
  bypassLoopbackProxy(env: Record<string, string | undefined>, address: string | undefined): void;
  knowledge: { sessionLaunch(projectId: string | null, harnessId: string, claudeConfigFile?: string): GraphLaunch };
  startMcpServer(sessionId: string, folders: string[], log: Log): Promise<McpServer>;
  closeMcpServer(server: McpServer): void;
  opencodeTools: {
    checkChoice(input: { launchId: string; projectPath: string; shell: string } & Partial<{ isNew: boolean | undefined; options: object | null | undefined }>): Promise<PlanChoice | Refusal | null>;
    plan(input: { launchId: string; projectPath: string; shell: string } & Partial<{ isNew: boolean | undefined; options: object | null | undefined; choice: PlanChoice | null | undefined; graph: unknown }>): OpencodeLaunch;
    command(launch: OpencodeLaunch, input: { shell: string; binary: string; args: string[] } & Partial<{ customArgs: unknown; preLaunchCmd: unknown }>): string;
    started(sessionId: string, session: { projectPath: string }, launch: OpencodeLaunch): Promise<{ ok: boolean; error?: string }> | null; // it reads its own part
    discard(launch: OpencodeLaunch | null | undefined): void;
  };
  createTerminalActivity(options: { shellName: string; canPollProcess: boolean }): TerminalActivity;
  startTerminalActivitySweep(): void;
  spawnSessionPty(file: string, args: string[], options: SessionPtyOptions, labels: Record<string, unknown>, privateToken?: string): SessionPty;
  wireSessionPty(sessionId: string, session: LaunchedSession, harness: LaunchHarness | null): void;
  claimKnownClaudeId(sessionId: string, session: LaunchedSession, options: { resumed: boolean }): void;
  sessionWindows: { takeOwnership(session: object | null | undefined, sender: unknown): void }; // it reads its own part of the session
  log: Log;
}

export function register(ipcMain: { handle(channel: string, listener: (...args: never[]) => unknown): unknown }, get: () => OpenTerminalDeps): void {
  ipcMain.handle('open-terminal', async (_event: IpcEvent | null | undefined, sessionId: string, projectPath: string, isNew: boolean, asked: LaunchOptions | null | undefined) => {
    const {
      withoutWindowLaunch, mainWindow, sessionsReady, shouldBlockArchivedSession, getMeta, activeSessions, reattachSession, fs,
      getCachedSession, shouldStartFresh, log, withForkProject, projects, DEFAULT_HARNESS, getHarness, BrowserWindow,
      confirmFolderTrust, effectiveShellProfileId, resolveShell, isWslShell, windowsToWslPath, path, encodeProjectPath,
      PROJECTS_DIR, readHead, endTools, closeMcpServer, opencodeTools, findOpenSession, cleanPtyEnv, shellArgs, shellEnv,
      shellEnvWrapperDir, spawnSessionPty, os, knowledge, CLIS_WITH_TOOLS, startMcpServer, launchedSessionError, giveTools,
      launchedSessionSettings, guardAgain, quoteArgvForShell, envSourcePrefix, loopbackProxyPrefix, isTokenVar, bypassLoopbackProxy,
      withoutToken, createTerminalActivity, process, claimKnownClaudeId, sessionWindows, startTerminalActivitySweep,
      wireSessionPty, endFailedStart, recordLaunchLink, accounts, accountWatch, claudeAccountPrefix, claudeConversationPrefix,
    } = get();
    let sessionOptions = withoutWindowLaunch(_event, asked); // `asked` stays as the window gave it, for recordLaunchLink
    if (!mainWindow) return { ok: false, error: 'no window' };
    await sessionsReady;

    const isPlainTerminal = sessionOptions?.type === 'terminal';
    if (shouldBlockArchivedSession({
      isNew,
      isPlainTerminal,
      archived: getMeta(sessionId)?.archived,
    })) {
      return { ok: false, error: 'Session is archived. Unarchive it before resuming.' };
    }

    // Reattach to existing session; a window that only shows a running one (reattachOnly) never starts one that ended
    const live = activeSessions.get(sessionId);
    if (live) return reattachSession(sessionId, live, _event?.sender || null);
    if (sessionOptions?.reattachOnly === true) return { ok: false, error: 'not running' };
    const openBefore = new Set(activeSessions.values()); // for reattachIfOpened, below

    // Spawn new PTY
    if (!fs.existsSync(projectPath)) {
      return { ok: false, error: `project directory no longer exists: ${projectPath}` };
    }

    // A session that never wrote a transcript cannot be resumed — the CLI has no
    // record of the id, and asking it to resume one produces an error the user
    // can do nothing about ("No saved session found with ID ..."). Start it
    // fresh instead, which is what re-opening a session that never got going
    // means in practice.
    const cachedSession = getCachedSession(sessionId);
    const startFresh = shouldStartFresh({
      isNew,
      isPlainTerminal,
      hasCachedSession: !!cachedSession,
      resumeExisting: !!sessionOptions?.resumeExisting,
    });
    if (startFresh && !isNew && !isPlainTerminal) {
      log.info(`[open-terminal] ${sessionId} has no transcript; starting a new session instead of resuming`);
    }

    // A session that belongs to a project gets the project folder and every
    // attached folder as extra directories, so the brief loads wherever it
    // starts and the agent can edit the repos. New sessions say which project
    // in their options; resumed ones are looked up by their assignment.
    let projectEnv: Record<string, string | undefined> = {};
    sessionOptions = withForkProject(optionsToStart(sessionId, sessionOptions, { event: _event, isNew, startFresh }), isPlainTerminal);
    if (!isPlainTerminal) {
      const launchProjectId = sessionOptions?.projectId || getMeta(sessionId)?.projectId || null;
      if (launchProjectId) {
        try {
          const ctx = projects.launchContext(launchProjectId, projectPath);
          if (ctx && ctx.addDirs.length) {
            sessionOptions = { ...(sessionOptions || {}), addDirs: projects.mergeAddDirs(sessionOptions?.addDirs, ctx.addDirs) };
            projectEnv = ctx.env;
          }
          // A project worktree is already the isolated checkout; asking Claude
          // for another one on top of it would nest worktrees.
          if (ctx?.worktree && sessionOptions?.worktree) {
            sessionOptions = { ...sessionOptions };
            delete sessionOptions.worktree;
            delete sessionOptions.worktreeName;
          }
        } catch (err) {
          log.error('[projects] launch context failed', err);
        }
      }
    }

    // Which CLI drives this session. The cached row is authoritative for anything
    // that already exists on disk; the caller only gets to say for a brand-new
    // session, which has no row yet.
    const runtimeId = isPlainTerminal
      ? null
      : (cachedSession?.runtime || sessionOptions?.runtime || DEFAULT_HARNESS);
    // Null only for a plain terminal, where it is read through `harness &&` and `harness?.`.
    const harness = runtimeId ? getHarness(runtimeId) : null;
    const isClaudeSession = runtimeId === DEFAULT_HARNESS;

    if (harness && !harness.buildLaunchArgs) {
      return { ok: false, error: `${harness.label} sessions cannot be launched yet` };
    }
    if (harness && harness.canFork === false && sessionOptions?.forkFrom) {
      return { ok: false, error: `${harness.label} sessions cannot be forked yet` };
    }
    // Both are raw shell by design, added to the command as they are (e.g.
    // --settings '{"outputStyle": "Learning"}', or "aws-vault exec profile --"):
    // only newlines are blocked, here, before anything is made or waited for.
    for (const key of harness ? ['customArgs', 'preLaunchCmd'] : []) {
      if (/[\r\n]/.test(String(sessionOptions?.[key] || ''))) return { ok: false, error: `${key} must not contain newlines` };
    }

    // The local.sh files the session's shell sources before it starts: in
    // the project folder only the project's, in an attached folder the
    // project's and then the folder's (projects.envFilesFor). A file that
    // cannot be read is logged and the session starts without it.
    let envFiles: string[] = [];
    const envProjectId = sessionOptions?.projectId || getMeta(sessionId)?.projectId || null;
    if (envProjectId) {
      try {
        envFiles = await projects.envFilesFor(envProjectId, projectPath);
      } catch (err) {
        log.error('[projects] environment files failed', err);
      }
    }

    // The Claude account, the strongest first: the one chosen for this session,
    // the one chosen for its project, and else what the environment files and
    // the shell say (null: not known before it runs). A conversation that goes
    // on, resumed or forked, stays in the account that keeps it. A
    // CLAUDE_CONFIG_DIR written in preLaunchCmd is part of the command, so it
    // wins over them all.
    let account: string | null = null;
    let conversation: { account: string; transcript: string } | null = null;
    if (isClaudeSession || isPlainTerminal) {
      const chosen = (isClaudeSession && sessionOptions?.claudeConfigDir) || (envProjectId && projects.claudeAccountOf(envProjectId)) || null;
      if (chosen && accounts.has(chosen)) account = chosen;
      // Never another account in its place: it would use that one's limits.
      else if (chosen && isClaudeSession && (startFresh && !sessionOptions?.forkFrom)) return { ok: false, error: sessionOptions?.claudeConfigDir
        ? `The Claude folder ${chosen} is not known or no longer exists. Choose another account.`
        : `The Claude folder of this project, ${chosen}, no longer exists. Choose another one in the project's menu, Claude account…` };
    }
    if (isClaudeSession && (!startFresh || sessionOptions?.forkFrom)) {
      const sourceId = sessionOptions?.forkFrom || sessionId;
      const folder = getCachedSession(sourceId)?.folder;
      if (folder) conversation = { account: accounts.idOfFolder(folder), transcript: ['projects', path.basename(folder), `${sourceId}.jsonl`].join('/') };
    }
    const launchAccount = conversation?.account ?? account;
    /** The one it should have, for what is decided before it runs. */
    const expectedAccount = launchAccount ?? accounts.lastUsedIn(projectPath);

    // Claude asks about every --add-dir it does not trust, again in every session.
    // Ask once here instead, while someone is at the desktop; a phone or a
    // schedule says it is unattended and gets Claude's own question.
    if (isClaudeSession && sessionOptions?.addDirs && !sessionOptions?.unattended) {
      const dirs = String(sessionOptions.addDirs).split(',').map(d => d.trim()).filter(Boolean);
      const sender = _event?.sender ? BrowserWindow.fromWebContents(_event.sender) : null;
      await confirmFolderTrust(sender && !sender.isDestroyed() ? sender : get().mainWindow, dirs);
    }

    // Resolve shell profile from effective settings
    const effectiveProfileId = effectiveShellProfileId(projectPath);
    // WSL profiles only work for plain terminals — Claude CLI sessions need the
    // Windows shell because session data lives on the Windows filesystem.
    const requestedProfile = resolveShell(effectiveProfileId);
    const shellProfile = (isWslShell(requestedProfile.path) && !isPlainTerminal)
      ? resolveShell('auto')
      : requestedProfile;
    const shell = shellProfile.path;
    const shellExtraArgs = [...(shellProfile.args || [])];
    const isWsl = isWslShell(shell);
    // For WSL, convert Windows path to /mnt/ path and pass via --cd;
    // the spawn cwd must remain a valid Windows path for wsl.exe itself.
    if (isWsl) {
      const wslCwd = windowsToWslPath(projectPath);
      shellExtraArgs.unshift('--cd', wslCwd);
    }
    log.info(`[shell] profile=${shellProfile.id} shell=${shell} args=${JSON.stringify(shellExtraArgs)}`);

    let knownJsonlFiles = new Set<string>();
    let sessionSlug: unknown = null;
    let projectFolder: string | null = null;

    if (isClaudeSession) {
      // Snapshot existing .jsonl files before spawning (for new session + fork/plan detection)
      // in the folder of the account it should have; the one it turns out to
      // have is looked at again once Claude runs (claude-account-watch.ts).
      projectFolder = otherAccountFolder(!startFresh ? cachedSession?.folder : null)
        || accounts.folderKey(expectedAccount, encodeProjectPath(projectPath));
      const claudeProjectDir = claudeFolderPath(PROJECTS_DIR, projectFolder);
      if (fs.existsSync(claudeProjectDir)) {
        try {
          knownJsonlFiles = new Set(
            fs.readdirSync(claudeProjectDir).filter(f => f.endsWith('.jsonl'))
          );
        } catch {}
      }

      // Read slug from the session's jsonl file (for plan-accept detection)
      if (!startFresh) {
        try {
          const jsonlPath = path.join(claudeProjectDir, sessionId + '.jsonl');
          const head = readHead(jsonlPath, 8192);
          const firstLines = head.split('\n').filter(Boolean);
          for (const line of firstLines) {
            const slug = fieldOf(JSON.parse(line), 'slug');
            if (slug) { sessionSlug = slug; break; }
          }
        } catch {}
      }
    }

    // A CLI that takes an id it did not make (OpenCode) is started on one in its
    // own format. The session stays under the id the caller knows until the CLI
    // records it, and is then re-keyed onto this one (resolvePendingLaunches).
    const launchId = (startFresh && harness?.newSessionId) ? harness.newSessionId() : sessionId;

    let ptyProcess: SessionPty;
    let mcpServer: McpServer | null = null;
    let given: GivenTools | null = null; // Axiboard's tools (giveTools)
    let opencodeLaunch: OpencodeLaunch | null = null; // opencodeTools.plan's, for an OpenCode session
    // Nothing this launch made may stay when its session does not start.
    const undoLaunch = () => {
      endTools(given?.tools);
      if (mcpServer) closeMcpServer(mcpServer);
      if (opencodeLaunch) opencodeTools.discard(opencodeLaunch);
    };
    // Asked again after the last wait: meanwhile, another launch may have started
    // this session, or an open one may have got its id. It must not have two
    // processes, so this launch ends and its window gets the open one.
    const reattachIfOpened = () => {
      const open = findOpenSession(activeSessions, sessionId, openBefore);
      if (!open) return null;
      undoLaunch();
      return reattachSession(...open, _event?.sender || null);
    };
    try {
      if (isPlainTerminal) {
        const reattached = reattachIfOpened();
        if (reattached) return reattached;

        // Plain terminal: interactive login shell, no claude command
        // Do not inherit Claude Code's nested-session marker if Axiboard was
        // itself launched from Claude; this is the user's shell and `claude`
        // should resolve normally from their profile/PATH.
        const terminalEnv: Record<string, string> = {
          ...cleanPtyEnv,
          TERM: 'xterm-256color', COLORTERM: 'truecolor', TERM_PROGRAM: 'iTerm.app', TERM_PROGRAM_VERSION: '3.6.6', FORCE_COLOR: '3', ITERM_SESSION_ID: '1',
        };
        delete terminalEnv.CLAUDECODE;
        // The environment files are sourced at the end of the shell's own
        // startup, through the startup files of shell-env.js.
        let terminalLaunch: { args: string[]; env: Record<string, string | undefined>; files: string[] } = { args: shellArgs(shell, undefined, shellExtraArgs), env: terminalEnv, files: [] };
        // The project's Claude account last, for a `claude` typed here.
        const accountText = account && !isWsl ? claudeAccountPrefix(shell, accounts.configDir(account)) : '';
        if ((envFiles.length || accountText) && !isWsl) {
          try {
            const files = accountText ? [...envFiles, shellEnv.ensureAccountFile(shellEnvWrapperDir(), accountText)] : envFiles;
            terminalLaunch = shellEnv.terminalEnvLaunch(shell, files, { wrapperDir: shellEnvWrapperDir(), env: terminalEnv, args: terminalLaunch.args });
            if (terminalLaunch.files.length) log.info(`[env] ${sessionId} sources ${terminalLaunch.files.join(', ')}`);
          } catch (err) {
            log.error('[env] terminal startup files failed', err);
          }
        }
        ptyProcess = spawnSessionPty(shell, terminalLaunch.args, {
          name: 'xterm-256color',
          cols: 120,
          rows: 30,
          cwd: isWsl ? os.homedir() : projectPath,
          env: terminalLaunch.env,
        }, {
          sid: sessionId, kind: 'terminal', shell: path.basename(shell), projectPath,
          projectId: sessionOptions?.projectId, trackId: sessionOptions?.trackId,
        });
      } else {
        // A project with the code graph on: its sessions get CBM's MCP server
        // when the agent has none of its own (knowledge.js sessionLaunch).
        const cli = present(harness, 'CLI of the session'); let graph: GraphLaunch = {}; // no CLI only for a plain terminal
        try {
          graph = knowledge.sessionLaunch(sessionOptions?.projectId || getMeta(sessionId)?.projectId || null, cli.id,
            ...(isClaudeSession && expectedAccount !== accounts.fallback() ? [accounts.configFile(expectedAccount)] : []));
          const { claudeServers: _forGiveTools, ...graphOptions } = graph;
          if (graphOptions.mcpConfig || graphOptions.mcpServers) sessionOptions = { ...(sessionOptions || {}), ...graphOptions };
        } catch (err) {
          log.warn('[knowledge] session launch', messageIn(err));
        }

        // Every wait comes before giveTools. While the app starts, the server for
        // the tools may not run yet. Even if this wait failed, the session starts.
        if (CLIS_WITH_TOOLS.has(cli.id)) {
          try { await get().sessionControlReady; } catch (err) { log.error('[session-control] not ready', err); }
        }

        // Start MCP server for this session so Claude CLI sends diffs/file opens to Axiboard
        // (skip if user disabled IDE emulation in global settings)
        if (isClaudeSession && sessionOptions?.mcpEmulation !== false) {
          try {
            mcpServer = await startMcpServer(sessionId, [projectPath], log);
          } catch (err) {
            log.error(`[mcp] Failed to start MCP server for ${sessionId}: ${saidBy(err)}`);
          }
        }

        // A model or effort chosen for OpenCode is checked with its service now,
        // when one runs (opencode-tools.js checkChoice).
        let opencodeChoice: PlanChoice | null = null;
        if (cli.id === 'opencode' && (sessionOptions?.opencodeModel || sessionOptions?.opencodeEffort)) {
          const checked = await opencodeTools.checkChoice({ launchId, projectPath, isNew: startFresh, options: sessionOptions, shell });
          if (isRefusal(checked)) { undoLaunch(); return { ok: false, error: checked.error }; }
          opencodeChoice = checked;
        }

        // Nothing may be awaited from here until the process starts.
        const reattached = reattachIfOpened();
        if (reattached) return reattached;
        // The options are final (giveTools only adds MCP servers to them).
        const launchError = launchedSessionError(sessionOptions);
        if (launchError) {
          undoLaunch();
          return { ok: false, error: launchError };
        }
        given = giveTools(sessionId, { harnessId: cli.id, projectPath, graph, launch: sessionOptions?.launch });
        // OpenCode gets them from the app once it has started, and the code
        // graph's server in its service; with either, or with a model chosen, it
        // starts through its launch script (opencode-tools.js).
        if (cli.id === 'opencode') {
          opencodeLaunch = opencodeTools.plan({
            launchId, projectPath, isNew: startFresh, options: sessionOptions, shell, choice: opencodeChoice, graph: graph.opencodeServer ?? null,
          });
          if (opencodeLaunch.error) {
            undoLaunch();
            return { ok: false, error: opencodeLaunch.error };
          }
        }

        // Argv is built by the harness and quoted here, so a value can never be spliced into the command line as shell
        // syntax. Only this code and the folder's own arguments give --settings: no option of a window, a phone or a schedule can.
        const launchInput: LaunchInput = { sessionId: launchId, isNew: startFresh, options: given ? { ...sessionOptions, ...given.options } : sessionOptions };
        const launchedSettings = launchedSessionSettings(cli.id, sessionOptions, projectPath, sessionId);
        if (launchedSettings) launchInput.settings = launchedSettings;
        const cliArgs = present(cli.buildLaunchArgs?.(launchInput), 'launch arguments'); // a harness without them was refused above

        let claudeCmd = cli.binary;
        if (cliArgs.length) claudeCmd += ' ' + quoteArgvForShell(shell, cliArgs);
        // The user's shell does the quoting of these two.
        if (sessionOptions?.customArgs) claudeCmd += ' ' + String(sessionOptions.customArgs) + guardAgain(shell, sessionOptions, sessionId, launchedSettings);
        if (sessionOptions?.preLaunchCmd) claudeCmd = String(sessionOptions.preLaunchCmd) + ' ' + claudeCmd;
        if (opencodeLaunch?.script) {
          claudeCmd = opencodeTools.command(opencodeLaunch, {
            shell, binary: cli.binary, args: cliArgs, customArgs: sessionOptions?.customArgs, preLaunchCmd: sessionOptions?.preLaunchCmd,
          });
        }

        // The environment files come first, after the user's own startup files
        // (-l -i) and ahead of preLaunchCmd, so its wrapper and the CLI both see
        // the variables. Only bash, zsh and sh (envSourcePrefix). The proxy
        // exclusions come after them.
        const envPrefix = envSourcePrefix(shell, envFiles);
        const proxyPrefix = given ? loopbackProxyPrefix(shell, given.proxyBypass) : '';
        const accountPrefix = (account ? claudeAccountPrefix(shell, accounts.configDir(account)) : '')
          + (conversation ? claudeConversationPrefix(shell, accounts.configDir(conversation.account), conversation.transcript) : '');
        claudeCmd = envPrefix + postCreatePrefix(sessionId, shell, given?.env) + accountPrefix + proxyPrefix + claudeCmd;
        if (envPrefix) log.info(`[env] ${sessionId} sources ${envFiles.join(', ')}`);

        if (mcpServer) claudeCmd += ' --ide';

        const ptyEnv: Record<string, string> = {
          ...cleanPtyEnv,
          TERM: 'xterm-256color', COLORTERM: 'truecolor',
          TERM_PROGRAM: 'iTerm.app', TERM_PROGRAM_VERSION: '3.6.6', FORCE_COLOR: '3', ITERM_SESSION_ID: '1',
          ...projectEnv,
        };
        // A shell that takes no prefix has the account in its environment.
        if (launchAccount && !accountPrefix) {
          const configDir = accounts.configDir(launchAccount);
          if (configDir) ptyEnv.CLAUDE_CONFIG_DIR = configDir; else delete ptyEnv.CLAUDE_CONFIG_DIR;
        }
        // A harness that cannot be told its session id up front gets to stamp the
        // environment instead, so its transcript can be recognised afterwards.
        if (startFresh && cli.launchEnv) Object.assign(ptyEnv, cli.launchEnv(sessionId));
        if (mcpServer) {
          ptyEnv.CLAUDE_CODE_SSE_PORT = String(mcpServer.port);
        }
        // Only a session's own token, and only where its CLI looks for it.
        for (const name of Object.keys(ptyEnv).filter(isTokenVar)) delete ptyEnv[name];
        Object.assign(ptyEnv, given?.env);
        if (given && !proxyPrefix) bypassLoopbackProxy(ptyEnv, given.proxyBypass);

        ptyProcess = spawnSessionPty(shell, shellArgs(shell, claudeCmd, shellExtraArgs), {
          name: 'xterm-256color',
          cols: 120,
          rows: 30,
          cwd: isWsl ? os.homedir() : projectPath,
          // TERM_PROGRAM=iTerm.app: Claude Code checks this to decide whether to emit
          // OSC 9 notifications (e.g. "needs your attention"). Without it, the packaged
          // app's minimal Electron environment won't trigger those sequences.
          env: ptyEnv,
        }, {
          sid: sessionId, kind: 'cli', runtime: runtimeId, projectPath,
          projectId: sessionOptions?.projectId, trackId: sessionOptions?.trackId, forkFrom: sessionOptions?.forkFrom,
          ide: mcpServer ? '1' : undefined,
          // The IDE server's key and port in the bridge: the next start finds the server again.
          ideKey: mcpServer?.key,
          idePort: mcpServer ? String(mcpServer.port) : undefined,
          // Its file's name and the hash of its token (never the token), which a
          // change of the session's id leaves as they are.
          launchId: given?.tools.launchId,
          tokenHash: given?.tools.tokenHash,
        }, given?.token);

      }
    } catch (err) {
      undoLaunch();
      return { ok: false, error: `Error spawning PTY: ${withoutToken(saidBy(err), given?.token)}` };
    }

    const session: LaunchedSession = {
      pty: ptyProcess, rendererAttached: true, exited: false,
      outputBuffer: [], outputBufferSize: 0, altScreen: false,
      projectPath, firstResize: true,
      projectFolder, knownJsonlFiles, sessionSlug,
      isPlainTerminal, runtime: runtimeId, forkFrom: sessionOptions?.forkFrom || null,
      // The folders the CLI was given with --add-dir: their skills and commands
      // are the session's too (the command catalog, command-catalog.js).
      launchAddDirs: isPlainTerminal ? [] : String(sessionOptions?.addDirs || '').split(',').map(d => d.trim()).filter(Boolean),
      // A plain terminal has no CLI to report a busy state, so one is derived
      // from the shell's own OSC 133 prompt marks, or from the PTY's foreground
      // process when the shell sends none. A harness session already has the
      // OSC 0 / OSC 9;4 handlers below.
      activity: isPlainTerminal ? createTerminalActivity({
        shellName: path.basename(shell),
        // On Windows `pty.process` is the console title, not a process name.
        canPollProcess: process.platform !== 'win32',
      }) : null,
      // Plain terminals have no transcript row to carry their project filing.
      // Keep the launch context on the live PTY so renderer reloads can put a
      // terminal started in an attached folder back into the same project/track.
      projectId: sessionOptions?.projectId || null,
      trackId: sessionOptions?.trackId || null,
      // Set for a harness whose real session id only appears once its transcript
      // does; cleared by resolvePendingLaunches when the transcript is matched.
      pendingLaunch: (harness?.needsIdDetection?.({ isNew: startFresh, options: sessionOptions })) ? {
        // What identifies the launch once the CLI records it: the id it was
        // started on, or the env tag a CLI copies into its transcript (codex).
        tag: launchId !== sessionId ? launchId : (harness.originatorTag ? harness.originatorTag(sessionId) : null),
        // A fork is identified by its parent, not by our env tag — codex copies
        // the originator from the thread being forked.
        forkFrom: sessionOptions?.forkFrom || null,
        projectPath,
        spawnedAt: Date.now(),
      } : null,
      mcpServer, _openedAt: Date.now(),
      tools: given?.tools || null,
      launchedAs: sessionId, // its first id, for findOpenSession
      launchAccount,
    };
    activeSessions.set(sessionId, session);
    claimKnownClaudeId(sessionId, session, { resumed: !startFresh });
    accountWatch.watch(session);
    // Started from a session window: its output goes there (session-windows.js).
    sessionWindows.takeOwnership(session, _event?.sender || null);
    if (session.activity) startTerminalActivitySweep();
    // In herdr-core, what a later start needs to pick this session up again.
    if (ptyProcess.relabel) {
      ptyProcess.relabel({
        openedAt: session._openedAt,
        pendingTag: session.pendingLaunch?.tag || '',
        pendingSpawnedAt: session.pendingLaunch ? session.pendingLaunch.spawnedAt : '',
      });
    }

    // An OpenCode session gets the tools now, and the start its script waits for
    // is prepared (opencode-tools.js). Only one whose model was chosen waits for
    // that here: it must not start without it, and then nothing of it stays.
    const opencodeRequired = opencodeLaunch ? opencodeTools.started(sessionId, session, opencodeLaunch) : null;
    if (opencodeRequired) {
      wireSessionPty(sessionId, session, harness);
      const prepared = await opencodeRequired;
      if (!prepared.ok) return endFailedStart(sessionId, session, prepared.error);
      // OpenCode may have written its row meanwhile, and resolvePendingLaunches
      // re-keyed the session: what follows is recorded under the id it has now.
      sessionId = session.realSessionId || sessionId;
    }

    // A session launched from a project is filed there. Recorded under whatever
    // id the session has right now; resolvePendingLaunches moves it to the real
    // id for a harness that only learns its id from the transcript.
    if (startFresh && !isPlainTerminal && sessionOptions?.projectId) {
      try {
        const assignment = projects.recordLaunchAssignment(sessionId, sessionOptions);
        if (assignment) {
          session.projectId = assignment.projectId;
          session.trackId = assignment.trackId;
          // Started from a phase or a todo on the project page.
          const item = sessionOptions.planItem;
          if (item?.itemText) projects.recordPlanLink(assignment.projectId, { kind: item.file, itemText: item.itemText, sessionId, linkKind: 'started' });
        }
      } catch (err) {
        log.error('[projects] could not record launch assignment', err);
      }
    }
    // Started by a schedule: the session remembers which, the schedule
    // remembers the run. Folder schedules have no project, so this is separate
    // from the assignment above.
    if (startFresh && !isPlainTerminal && sessionOptions?.scheduleId) {
      try { projects.recordScheduleRun(sessionOptions.scheduleId, sessionId); } catch (err) {
        log.error('[schedule] could not record the run', err);
      }
    }
    // Started by another session: which one, and its squad. And what the window asked for it, and the engine of its process (only herdr-core's outlives the app).
    recordLaunchLink(sessionId, { startFresh, isPlainTerminal, sessionOptions, asked, engine: launchEngineOf(ptyProcess) });
    // A resumed project session is a project session too, for the plan watcher.
    if (!isPlainTerminal && !session.projectId) {
      const meta = getMeta(session.realSessionId || sessionId);
      if (meta?.projectId) { session.projectId = meta.projectId; session.trackId = meta.trackId || null; }
    }

    if (!opencodeRequired) wireSessionPty(sessionId, session, harness);

    if (sessionOptions?.forkFrom) {
      log.info(`[fork-spawn] id=${sessionId} forkFrom=${sessionOptions.forkFrom} folder=${projectFolder} knownFiles=${knownJsonlFiles.size}`);
    }

    return { ok: true, reattached: false, mcpActive: !!mcpServer };
  });
}
