// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session's launch is given and what it makes (open-terminal.ts and the open-terminal-* modules beside it).

import type { AgentSessionLink } from '../../../shared/src/agent-profile';
import type { OtherCli } from '../../../shared/src/other-cli';
import type { SavedCli } from '../../common/other-clis';
import type { AgentStart } from '../agents/agent-launch-types';
import type { ClaudeAccounts } from '../claude-accounts';
import type * as FsModule from 'fs';
import type * as NodePty from 'node-pty';
import type * as OsModule from 'os';
import type * as PathModule from 'path';
import type { HcPty } from '../hc-engine';
import type { SessionTools } from '../main-types';
import type { PlanChoice } from '../opencode-tools';
import type { StartupWatch } from './startup-watch';
import type * as SessionLaunchModule from '../session-launch';
import type * as ShellProfilesModule from '../shell-profiles';
import type { TerminalActivity } from '../terminal-activity';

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

/** The options of a call, when it gives any. */
export type Options = LaunchOptions | null | undefined;

/** What a window, a phone, a schedule or another session asks of a launch; only what open-terminal reads. */
export interface LaunchOptions {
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
  /** Another session starts it (remote-launch.ts): the trust of the attached folders is recorded again. */
  renewTrust?: boolean;
  mcpEmulation?: boolean;
  opencodeModel?: string;
  opencodeEffort?: string;
  planItem?: { itemText?: string; file?: string } | null;
  scheduleId?: string | null;
  /** A terminal that runs a CLI the user added (other-clis.ts), by its id: a window never gives the command. */
  otherCliId?: unknown;
  /** The agent profile a new session starts with. A session that has one already keeps it. */
  agentProfileId?: string | null;
  agentHow?: unknown;
  agentReadOnly?: boolean;
  /** The session Ask was made from: where the answer goes back to. */
  agentFromSessionId?: unknown;
  /** What the user chose in the dialog in place of the agent's own choices. */
  agentOverrides?: unknown;
  /** Set by main alone, in agent-launch.ts. */
  agentStart?: AgentStart;
  /** Set by main alone, in agent-launch.ts: the agent's Claude account, after the session's and the project's. */
  agentClaudeConfigDir?: string;
  /** The session an asked agent may read (app/handoff-wiring.ts). */
  continueFrom?: unknown;
  /** Set by main alone, in agents/agent-channel.ts: what a Codex or OpenCode session takes as its agent's instructions. */
  agentInstructions?: string;
  [option: string]: unknown;
}

/** The CLI that drives a session (harnesses/), as a launch uses it. */
export interface LaunchHarness {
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

export interface LaunchInput {
  sessionId: string;
  isNew: boolean;
  options?: LaunchOptions | null;
  settings?: unknown;
}

/** A session's PTY, from node-pty or herdr-core; herdr-core's can be given labels after the start. */
export interface SessionPty {
  relabel?(labels: Record<string, unknown>): void;
  pid?: number | null;
  kill(): void;
}

export interface McpServer {
  port: number;
  /** Its key in the IDE bridge, which herdr-core keeps in the session's labels. */
  key: string;
}

/** Axiboard's tools for a session (giveTools in main.js). */
export interface GivenTools {
  tools: SessionTools;
  options?: Record<string, unknown>;
  env: Record<string, string> | undefined;
  token?: string;
  proxyBypass?: string;
}

/** The code graph's MCP server for a session (knowledge.js sessionLaunch). */
export interface GraphLaunch {
  claudeServers?: Record<string, unknown>;
  mcpConfig?: unknown;
  mcpServers?: unknown[];
  opencodeServer?: unknown;
}

/** A model or effort OpenCode's service refused (opencode-tools.js checkChoice). */
export type Refusal = { error: string };

/** How an OpenCode session starts (opencode-tools.js plan). */
export interface OpencodeLaunch {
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
  /** The CLI the user added that this terminal runs; none for a shell. */
  otherCli?: OtherCli;
  runtime: string | null;
  forkFrom: string | null;
  launchAddDirs: string[];
  activity: TerminalActivity | null;
  projectId: string | null;
  trackId: string | null;
  pendingLaunch: { tag: string | null; forkFrom: string | null; projectPath: string; spawnedAt: number } | null;
  mcpServer: McpServer | null;
  _openedAt: number;
  /** A Claude session is watched until its CLI has started (startup-watch.ts). */
  _startup?: StartupWatch;
  tools: GivenTools['tools'] | null;
  launchedAs: string;
  /** Of an agent's codex session: what its conversations carry (app/pending-launch.ts). */
  originTag?: string;
  realSessionId?: string;
  /** The Claude account it was started for, when Axiboard chose it (claude-account-watch.ts). */
  launchAccount?: string | null;
}

export type OpenResult = { ok: boolean; error?: unknown; reattached?: boolean; mcpActive?: boolean; [field: string]: unknown };

export interface IpcEvent {
  sender?: unknown;
}

export interface Log {
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
  debug(...args: unknown[]): void;
}

export interface OpenTerminalDeps {
  withoutWindowLaunch(event: unknown, sessionOptions: Options): Options;
  withForkProject(sessionOptions: Options, isPlainTerminal: boolean): Options;
  reattachSession(sessionId: string, session: LaunchedSession, sender: unknown): OpenResult;
  launchedSessionError(sessionOptions: Options): string | null;
  launchedSessionSettings(harnessId: string, sessionOptions: Options, projectPath: string, sessionId: string): unknown;
  guardAgain: (shell: string, sessionOptions: Options, sessionId: string, settings: unknown) => string;
  recordLaunchLink(sessionId: string, launch: { startFresh: boolean; isPlainTerminal: boolean; sessionOptions?: LaunchOptions | null; asked?: LaunchOptions | null; engine?: 'hc' | 'inside'; projectPath?: string }): void;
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
  /** A CLI the user added, with its command, by its id. */
  otherCli(id: unknown): SavedCli | undefined;
  DEFAULT_HARNESS: string;
  getHarness(id: string): LaunchHarness;
  BrowserWindow: { fromWebContents(contents: unknown): { isDestroyed(): boolean } | null };
  confirmFolderTrust(win: unknown, dirs: string[]): Promise<unknown>;
  renewFolderTrust(projectId: string | null): Promise<unknown>;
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

/** What one call of open-terminal asks, and main.js's state as it was when it began. */
export interface LaunchRequest {
  deps: OpenTerminalDeps;
  event: IpcEvent | null | undefined;
  sessionId: string;
  projectPath: string;
  isNew: boolean;
}

/** How the session starts, settled from its options before anything of it is made. */
export interface StartOptions {
  isPlainTerminal: boolean;
  cachedSession: ReturnType<OpenTerminalDeps['getCachedSession']>;
  startFresh: boolean;
  sessionOptions: Options;
  projectEnv: Record<string, string | undefined>;
  /** Why the agent of the session does not let it start. */
  refused?: OpenResult;
  /** The agent the session is bound to once it has started (agents/agent-launch.ts). */
  agentLink?: AgentSessionLink;
  /** Another session, or a task it wrote, starts the agent: its account is not used. */
  agentBySession?: boolean;
}

/** The CLI that drives it; none for a plain terminal. */
export interface ChosenCli {
  runtimeId: string | null;
  harness: LaunchHarness | null;
  isClaudeSession: boolean;
}

/** The Claude account it starts with, and the conversation it goes on with. */
export interface ChosenAccount {
  account: string | null;
  conversation: { account: string; transcript: string } | null;
  launchAccount: string | null;
  /** The one it should have, for what is decided before it runs. */
  expectedAccount: string;
}

/** The CLI the user added that a terminal runs; none for a shell and for a CLI's session. */
export interface ChosenOtherCli {
  otherCli: SavedCli | undefined;
}

/** The shell it runs in. */
export interface LaunchShell {
  shell: string;
  shellExtraArgs: string[];
  isWsl: boolean;
}

/** What is on disk of a Claude session before it starts. */
export interface TranscriptSnapshot {
  projectFolder: string | null;
  knownJsonlFiles: Set<string>;
  sessionSlug: unknown;
}

/** Everything settled before the process starts. */
export interface Launch extends LaunchRequest, StartOptions, ChosenCli, ChosenOtherCli, ChosenAccount, LaunchShell, TranscriptSnapshot {
  envFiles: string[];
  launchId: string;
  /** The sessions that were open when this launch began, for reattachIfOpened. */
  openBefore: Set<LaunchedSession>;
}

/** What a launch made that must not stay when its session does not start. */
export interface Made {
  mcpServer: McpServer | null;
  /** Axiboard's tools (giveTools). */
  given: GivenTools | null;
  /** opencodeTools.plan's, for an OpenCode session. */
  opencodeLaunch: OpencodeLaunch | null;
}

/** A start: the session's process, or what the call answers without one. */
export type Started = { pty: SessionPty } | { answer: OpenResult };
