// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Axiboard's tools for sessions (session-control.ts), put together from what
// main.ts has: what a running session may do to others. Claude and Codex use
// them through a local MCP server (session-control-mcp.ts), each session with
// its own token (session-control-tokens.ts); OpenCode on a connection of the
// app's to its service (opencode-tools.ts). With them go the squads' messages
// (squad-store.ts) and the lines that wake a session to read them
// (squad-delivery.ts).
//
// What main.ts keeps in a `let` comes as a function: it is read when something
// happens, not when this is made.

import type { WithMentions } from '../agents/agent-tools';
import { AgentLinks } from '../agents/links';
import { registerSessionAgents } from '../agents/mentions';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import type { App, BrowserWindow } from 'electron';
import type { NotificationPage } from '../../../shared/src/notifications-model';
import type { ControlDeps, DbModule, HarnessesModule, ScheduleReaders, StatesModule } from '../main-types';
import { narrowed } from '../../common/narrow';
import type { ManageSources } from '../manage/manage-types';
import { registerSessionChanges } from '../ipc/session-changes';
import type { Confirmations } from '../manage/confirmations';
import { createAgentPrompts } from '../schedules/agent-prompts';
import { createConfirmations } from './confirmation-wiring';
import type { IpcMainLike } from '../ipc/handler-types';
import type { UserUndo } from '../manage/change-control';
import { ChangeLog } from '../manage/change-log';
import { carryClaudeAnswers, changeViewOf, taskSources } from './session-control-parts';
import { createSessionAgents, holdTaskLimit, withAgents, type ConsultHost, type SessionAgentsDeps } from './agent-tools-wiring';
import type { createChangeView } from '../manage/change-view';
import { createSessionTextIndex } from '../manage/session-text-index';
import { restoreStarPlace } from '../manage/star-place';
import { newMessageId } from '../opencode-sessions';
import type { createOpencodeTools } from '../opencode-tools';
import { getAuthMode } from '../codex-auth';
import { createLaunchQuota } from '../launch-quota';
import { claudeUsage, codexUsage } from '../usage-cache';
import { lastMessages, type createSessionControl } from '../session-control';
import { withScreenTools, type ScreenTools } from '../screen/screen-tools';
import { withQueueTools, type QueueSessions } from '../merge-queue/session-bridge';
import type { SessionHost } from '../merge-queue/session-place';
import type { FixerHost } from '../merge-queue/fixers';
import type { createMcpHttpServer, createRpcHandler } from '../session-control-mcp';
import type { ControlTokens, createControlTokens } from '../session-control-tokens';
import type { ProjectSessionRow } from '../session-control-types';
import type { SessionAlert } from '../session-alerts';
import { SessionAwaitings, type AwaitingDeps } from '../session-awaiting';
import { sessionTitle } from '../session-title';
import { awaitsPostCreate } from '../worktree-setup';
import { withSendNow, type WithSendNow } from '../send-now';
import type { createSquadDelivery, SquadDeliveryOptions } from '../squad-delivery';
import type { createSquadStore, SquadStore } from '../squad-store';
import { WorktreeSettings } from '../worktree-settings';
import type { PlaceAsker } from './place-asker';
import { SessionToolsServer, type SessionToolsServerDeps } from './session-tools-server';
import { createTypeIntoSession } from './terminal-io';
import { isObject } from '../../common/unknown-values';

type OpencodeToolsOptions = Parameters<typeof createOpencodeTools>[0];
/** rekey is also handed a 'session-detected' event's arguments as they come (old id, new id); a wake's message may have no id yet. */
type OpencodeTools = ReturnType<typeof createOpencodeTools> & {
  rekey(...args: unknown[]): void;
  prompt(id: string, line: string, messageId: string | null): Promise<string>;
  findPrompt(id: string, messageId: string | null): Promise<string>;
};
/** A transcript's records, as lastMessages reads them, and a session of the project tree, which has its id. */
const isEntry = (value: unknown): value is NonNullable<Parameters<typeof lastMessages>[0]>[number] => value === undefined || typeof value === 'object';
const isRow = (value: unknown): value is ProjectSessionRow => isObject(value);
/** What createWorktree answers, the refusal and what was made. */
type Made = Awaited<ReturnType<ControlDeps['createWorktree']>>;
const isMade = (value: unknown): value is Made => isObject(value) && (!!value.error || isObject(value.worktree));
/** What the window's own handlers of stop-session and get-notifications answer (ipc/sessions.ts, notification-center.ts). */
const isStopAnswer = (value: unknown): value is ReturnType<ControlDeps['stopSession']> => isObject(value);
const isNotificationPage = (value: unknown): value is NotificationPage => isObject(value);
type Sink = (channel: string, args: unknown[]) => void;

export interface SessionControlWiringDeps extends Omit<SessionToolsServerDeps, 'server' | 'tokens' | 'opencode'> {
  /** The parts, as main.ts required them. */
  make: {
    createSessionControl: typeof createSessionControl;
    createControlTokens: typeof createControlTokens;
    createMcpHttpServer: typeof createMcpHttpServer;
    createRpcHandler: typeof createRpcHandler;
    createOpencodeTools: typeof createOpencodeTools;
    createSquadStore: typeof createSquadStore;
    createSquadDelivery: typeof createSquadDelivery;
  };
  app: Pick<App, 'getVersion'> & Partial<Pick<App, 'on'>>;
  claudeAccounts: import('../launch-quota').LaunchQuotaDeps['accounts'];
  log: { info(...args: unknown[]): void; warn(...args: unknown[]): void; error(...args: unknown[]): void };
  db: DbModule;
  projects: typeof import('../projects') & ScheduleReaders;
  sessionStates: StatesModule['sessionStates'];
  launcher: ControlDeps['launcher'];
  emit: (channel: string, ...args: unknown[]) => void;
  addSink: (sink: Sink) => unknown;
  settingsFor: ControlDeps['settingsFor'];
  getHarness: HarnessesModule['getHarness'];
  isCliEnabled: ControlDeps['isCliEnabled'];
  /** What the agents did (app/activity-wiring.ts). */
  activity: ManageSources['activity'];
  /** The app's own handler of a channel, as a window calls it (ipc-registry.ts). */
  ask: (channel: string, ...args: unknown[]) => unknown;
  taskManager: { listProcesses(): { projectPath: string; label: string; pid?: number }[] };
  places: Pick<PlaceAsker, 'inFront'>;
  mainWindow: () => BrowserWindow | null;
  notices: () => { ready: string[] };
  /** The channels of the changes of sessions, for the computer's windows only. */
  ipcMain: Pick<IpcMainLike, 'handle'>;
  /** Whether someone looks at a session on this computer, whether it has a window of its own, and whether a diff waits in its panel. */
  isLooking: (sessionId: string) => boolean;
  inOwnWindow: (sessionId: string) => boolean;
  hasPendingDiff: (sessionId: string) => boolean;
  alerts: () => SessionAlert[];
  notify: ControlDeps['notify'];
  devices: ManageSources['devices'];
  createWorktree: (projectId: string, spec: Record<string, unknown>) => Promise<unknown>;
  buildProjectsFromCache: (showArchived: boolean) => { projectPath: string; sessions: { type?: string }[] }[];
  /** A conversation's last entries, folded into `count` messages (transcript-reads.ts). */
  readMessages: <T>(sessionId: string, count: number, fold: (entries: unknown[], count: number, cli: string) => T[]) => Promise<T[]>;
  /** Claude Code's config files, one for each account, and its answer for a folder about CLAUDE.md imports (claude-trust.ts). */
  claudeConfigFiles: () => string[];
  /** The agent profiles, the check before one starts, and what a question to one needs (app/agent-tools-wiring.ts). */
  agents: SessionAgentsDeps['agents'];
  preflight: SessionAgentsDeps['preflight'];
  consult: ConsultHost;
  copyIncludesDecision: (from: string, to: string, options: { file: string }) => Promise<{ error?: string; keys?: string[] }>;
}

// What may change whether a session can take a wake line now.
const DELIVERY_EVENTS = new Set(['cli-busy-state', 'cli-subagent-state', 'terminal-notification', 'process-exited']);

interface OpencodeParts {
  control: ReturnType<typeof withQueueTools>;
  folderSettings: WorktreeSettings<ReturnType<ControlDeps['settingsFor']>>;
  handleRpc: unknown;
}

/** What OpenCode's tools are made from (opencode-tools.ts). */
function opencodeOptions({ activeSessions, db, emit, getHarness, log }: SessionControlWiringDeps, { control, folderSettings, handleRpc }: OpencodeParts): OpencodeToolsOptions {
  return {
    dataDir: db.DATA_DIR,
    home: os.homedir(),
    harness: () => getHarness('opencode'),
    handleRpc,
    checkCaller: (id) => control.checkCaller(id),
    settingsFor: (folder) => folderSettings.settingsFor(folder),
    sessions: activeSessions,
    emit,
    texts: {
      has: (id) => !!db.getMeta(id)?.opencodeText,
      set: (id, written) => {
        db.setOpencodeText(id, written);
      },
    },
    hadAgent: (id) => new AgentLinks(db.database).linkOf(id) !== null,
    moreInstructions: (id) => control.instructionsFor({ callerId: control.shared.live.currentId(id) }),
    log,
  };
}

type LiveRead = (id: string) => { projectId?: string | null; runtime?: string } | null | undefined;

/** The project of a session: what was saved of it, else what runs now. */
const projectFrom = (db: SessionControlWiringDeps['db'], live: LiveRead) => (id: string) => db.getMeta(id)?.projectId ?? live(id)?.projectId ?? null;

/** What the agents' tools are made of: they go over every other set, with the limit of an agent's session. */
function agentToolsOf({ agents, consult, db, emit, isCliEnabled, log }: SessionControlWiringDeps, own: Pick<Parameters<typeof withAgents>[1], 'confirmations' | 'changes'>, live: LiveRead): Parameters<typeof withAgents>[1] {
  return { agents, consult, db, emit, isCliEnabled, log, ...own, projectOf: projectFrom(db, live), runtimeOf: (id) => live(id)?.runtime };
}

function sessionAgentsOf({ agents, preflight, db }: SessionControlWiringDeps, live: LiveRead): ReturnType<typeof createSessionAgents> {
  return createSessionAgents({ agents, preflight, db, projectOf: projectFrom(db, live) });
}

/** What is marked of a scheduled task that a session wrote: its prompt, and the limit of a limited session. */
function taskMarks(deps: SessionControlWiringDeps): Pick<ManageSources, 'markAgentPrompt' | 'holdAgentTask'> {
  return {
    markAgentPrompt: (id, prompt) => {
      createAgentPrompts(deps.db.database).mark(id, prompt);
    },
    holdAgentTask: (id, callerId) => {
      holdTaskLimit(deps, id, callerId);
    },
  };
}

function launchQuotaOf({ claudeAccounts, projects }: SessionControlWiringDeps): ReturnType<typeof createLaunchQuota> {
  return createLaunchQuota({ claudeUsage: claudeUsage.raw, codexUsage: codexUsage.raw, codexAuthMode: getAuthMode, accounts: claudeAccounts, claudeAccountOf: (id) => projects.claudeAccountOf(id), now: () => Date.now() });
}

/** Who waits for something else than the user (session-awaiting.ts). `live` is there once the tools are made. */
function awaitingsOf({ activeSessions, db, emit, getSetting, setSetting }: SessionControlWiringDeps, live: AwaitingDeps['live']): SessionAwaitings {
  const titleOf = (id: string): string => sessionTitle({ meta: db.getMeta(id), row: db.getCachedSessionInfo(id), live: activeSessions.get(id) });
  return new SessionAwaitings({ sessions: () => activeSessions, live, titleOf, emit, getSetting, setSetting });
}

export class SessionControlWiring {
  readonly squads: SquadStore;
  readonly delivery: ReturnType<typeof createSquadDelivery> & WithSendNow;
  readonly awaitings: SessionAwaitings;
  readonly control: ReturnType<typeof withQueueTools> & WithMentions;
  /** What the core is made from, for the tools of the apps outside Axiboard too (external-apps-wiring.ts). */
  readonly host: ControlDeps & { app: ManageSources };
  /** The merge queue's tools, once the app has made the queue (merge-queue-wiring.ts). */
  private queueSessions: QueueSessions | null = null;
  /** The tools that look at the screen, once the app has made them (screen-wiring.ts). */
  private screenTools: ScreenTools | null = null;
  readonly tokens: ControlTokens;
  readonly opencode: OpencodeTools;
  /** The MCP server, and what each session gets to reach it. */
  readonly server: SessionToolsServer;
  private readonly deps: SessionControlWiringDeps;
  /** The settings that apply in a folder, also in a worktree a session was started in. */
  private readonly folderSettings: WorktreeSettings<ReturnType<ControlDeps['settingsFor']>>;
  private readonly confirmations: Confirmations;
  /** The log of changes in words, with the user's undo: for the windows, and for the voice (voice-wiring.ts). */
  readonly changeView: ReturnType<typeof createChangeView>;
  private changeLog: ChangeLog | null = null;
  /** The user's undo of a change, which the core offers when it is made. */
  private userUndo: UserUndo = () => Promise.resolve({ ok: false, error: 'Axiboard cannot undo changes now.' });

  constructor(deps: SessionControlWiringDeps) {
    const { make, db, log, addSink, app } = deps;
    this.deps = deps;
    this.folderSettings = new WorktreeSettings(deps);
    const appVersion = app.getVersion();
    this.squads = make.createSquadStore({ dir: path.join(db.DATA_DIR, 'squads') });
    this.delivery = this.makeDelivery();
    this.confirmations = createConfirmations(deps);
    this.awaitings = awaitingsOf(deps, () => this.control.shared.live);
    this.host = this.controlDeps();
    const withQueue = withQueueTools(make.createSessionControl(this.host), () => this.queueSessions);
    const [own, live] = [{ confirmations: () => this.confirmations, changes: () => this.changes() }, (id: string) => this.liveStateOf(id)];
    this.control = withAgents(
      withScreenTools(withQueue, () => this.screenTools),
      agentToolsOf(deps, own, live),
    );
    this.changeView = changeViewOf(
      db,
      () => this.changes(),
      (sessionId, id) => this.userUndo(sessionId, id),
    );
    registerSessionChanges(deps.ipcMain, this.changeView);
    registerSessionAgents(deps.ipcMain, this.control, (id) => this.sessionHasTools(id));
    // Every event from the start of the app, not from when the server runs.
    addSink((channel, args) => this.control.onLiveEvent(channel, args));
    addSink((channel) => this.awaitings.onEvent(channel)); // after it, as it knows the ids the sessions have now
    addSink((channel, args) => {
      this.wakeOn(channel, args);
    });
    addSink((channel, args) => {
      this.followIds(channel, args);
    });
    this.tokens = make.createControlTokens({ db });
    const server = make.createMcpHttpServer({ control: this.control, tokens: this.tokens, log, appVersion });
    this.opencode = make.createOpencodeTools(opencodeOptions(deps, { control: this.control, folderSettings: this.folderSettings, handleRpc: make.createRpcHandler({ control: this.control, log, appVersion }) }));
    addSink((channel, args) => {
      if (channel === 'session-detected') this.opencode.rekey(...args);
    });
    this.server = new SessionToolsServer({ ...deps, settingsFor: this.folderSettings.settingsFor, server, tokens: this.tokens, opencode: this.opencode });
  }

  // --- The merge queue ---

  /** What the queue asks about sessions. */
  get queueHost(): SessionHost {
    const { db } = this.deps;
    return {
      liveSession: (id) => {
        const state = this.liveStateOf(id);
        return state ? { folder: state.projectPath, projectId: db.getMeta(id)?.projectId ?? state.projectId } : null;
      },
      getMeta: (id) => db.getMeta(id),
      setSessionLaunch: (id, link) => db.setSessionLaunch(id, link),
      squadMembers: (squadId) => db.squadMembers(squadId),
      post: (message) => this.squads.post(message),
      wake: (id, line) => {
        this.delivery.enqueue(id, line);
      },
      hasTools: (id) => this.sessionHasTools(id),
    };
  }

  /** What starting a fixer asks of the app. */
  get fixerHost(): FixerHost {
    const { db, isCliEnabled, launcher, notify, sessionsReady, sessionStates, activeSessions } = this.deps;
    return {
      ready: sessionsReady,
      isCliEnabled,
      launcher,
      notify,
      running: () =>
        sessionStates(activeSessions)
          .filter((state) => !state.exited && state.type === 'cli')
          .map((state) => ({ sessionId: state.sessionId, folder: state.projectPath })),
      settingsFor: this.folderSettings.settingsFor,
      runtimeOf: (id) => db.getCachedSessionInfo(id)?.runtime ?? null,
      createWorktree: (projectId, spec) => this.createWorktree(projectId, spec),
      carryAnswers: (from, to) => carryClaudeAnswers(this.deps, from, to),
    };
  }

  serveQueue(sessions: QueueSessions): void {
    this.queueSessions = sessions;
  }

  serveScreen(tools: ScreenTools): void {
    this.screenTools = tools;
  }

  // --- What the parts ask of the app ---

  /** Typed into Claude's and Codex's terminal; sent to OpenCode through its service, never typed there. */
  private makeDelivery(): ReturnType<typeof createSquadDelivery> & WithSendNow {
    const { activeSessions, make } = this.deps;
    const options: SquadDeliveryOptions = {
      stateOf: (id) => this.deliveryState(id),
      write: createTypeIntoSession(() => ({ activeSessions })).typeIntoSession,
      confirmIdle: async (id) => (await this.opencode.state(id)) === 'idle',
      sendPrompt: (id, line, messageId) => this.opencode.prompt(id, line, messageId),
      findPrompt: (id, messageId) => this.opencode.findPrompt(id, messageId),
      newMessageId,
      onSent: (id) => this.awaitings.wrote(id),
    };
    return withSendNow(make.createSquadDelivery(options), options);
  }

  private controlDeps(): ControlDeps & { app: ManageSources } {
    const { activeSessions, db, isCliEnabled, launcher, log, notify, projects, sessionStates: statesOf } = this.deps;
    return {
      launcher,
      db,
      projects: {
        listProjects: () => db.listProjects(),
        listProjectFolders: (id) => db.listProjectFolders(id),
        listTracks: (id) => db.listTracks(id),
        listSchedules: () => projects.listSchedules(),
        createSchedule: (spec) => projects.createSchedule(spec),
        resolveScheduleContext: projects.resolveScheduleContext,
        isInside: projects.isInside,
        listProjectSessions: (id, archived) => this.projectSessionRows(id, archived),
        hasSessions: (folder) => this.folderHasSessions(folder),
      },
      liveStates: () => statesOf(activeSessions),
      liveState: (id) => this.liveStateOf(id),
      readTail: (id, count) => this.readLastMessages(id, count),
      // The Stop button's own (ipc/sessions.ts).
      stopSession: (id) => Promise.resolve(narrowed(this.deps.ask('stop-session', id), isStopAnswer, 'the answer of a stop')),
      // What OpenCode's service says a session does, for the waits, and the stop there of
      // one whose terminal has closed (opencode-tools.ts).
      agentState: (id) => this.opencode.state(id),
      stopEnded: (id, folder) => this.opencode.stopEnded(id, folder),
      settingsFor: this.folderSettings.settingsFor,
      isCliEnabled,
      log,
      notify,
      usage: launchQuotaOf(this.deps),
      beginWait: (callerId, ids, seconds) => this.awaitings.begin(callerId, ids, seconds),
      newId: () => randomUUID(),
      squads: this.squads,
      wake: (id, line) => {
        this.delivery.enqueue(id, line);
      },
      hasTools: (id) => this.sessionHasTools(id),
      createWorktree: (projectId, spec) => this.createWorktree(projectId, spec),
      carryClaudeAnswers: (from, to) => carryClaudeAnswers(this.deps, from, to),
      // read_plan and update_plan: the projects' plans in the database (plan-store.ts).
      plans: projects.planTools(),
      agents: sessionAgentsOf(this.deps, (id) => this.liveStateOf(id)),
      app: this.sources(),
    };
  }

  /** What the tools that look at Axiboard itself read of it (manage/). */
  private sources(): ManageSources {
    const { activity, alerts, ask, db, devices, mainWindow, notices, places, projects, taskManager } = this.deps;
    let find: ReturnType<typeof createSessionTextIndex> | null = null;
    return {
      ask,
      alerts,
      activity,
      devices,
      unread: () => notices().ready,
      place: () => places.inFront(mainWindow()),
      now: () => Date.now(),
      changes: () => this.changes(),
      offerUndo: (undo) => {
        this.userUndo = undo;
      },
      restoreStar: (id, place) => {
        restoreStarPlace(db.database, id, place);
        this.deps.emit('projects-changed');
      },
      screen: this.screen(),
      runningTasks: () => taskManager.listProcesses(),
      ...taskSources(projects),
      confirmations: () => this.confirmations,
      ...taskMarks(this.deps),
      schedules: () => projects.listSchedules().map((schedule) => ({ ...schedule, paused: projects.schedulePausedReason(schedule) })),
      notifications: () => narrowed(ask('get-notifications', 'unread'), isNotificationPage, 'a page of notifications').items,
      findText(query) {
        find ??= createSessionTextIndex(db.database);
        return find(query);
      },
    };
  }

  /** The windows, as open_in_axiboard sees them. */
  private screen(): ManageSources['screen'] {
    const { emit, hasPendingDiff, inOwnWindow, isLooking } = this.deps;
    return { isLooking, inOwnWindow, hasPendingDiff, send: emit };
  }

  /** The log of what sessions changed, made with its table when it is first asked for. */
  private changes(): ChangeLog {
    this.changeLog ??= new ChangeLog(this.deps.db.database, Date.now, () => {
      this.deps.emit('session-changes-changed', this.changes().sessions());
    });
    return this.changeLog;
  }

  /** A session that changes its id keeps its changes in that log; a detected id is the same conversation under its real one. */
  private followIds(channel: string, [from, to]: unknown[]): void {
    if (channel !== 'session-detected' && channel !== 'session-forked') return;
    if (typeof from === 'string' && typeof to === 'string' && to && from !== to) this.changes().rekey(from, to, channel === 'session-detected');
  }

  /** A worktree for a session, made as the Worktrees tab makes one; the folder it comes from gives it its settings. */
  private async createWorktree(projectId: string, spec: Record<string, unknown>) {
    const made = narrowed(await this.deps.createWorktree(projectId, spec), isMade, 'the answer of a new worktree');
    if (!made.error) this.folderSettings.remember(made.worktree.path, String(spec.repoPath));
    return made;
  }

  /** The sessions the Sessions tab shows in a project, its tracks' too. */
  private projectSessionRows(projectId: string, archived = false): ReturnType<ControlDeps['projects']['listProjectSessions']> {
    const node = this.deps.projects.buildProjectTree(archived).projects.find((project) => project.id === projectId);
    const rows = node ? [...node.sessions, ...node.tracks.flatMap((track) => track.sessions)] : [];
    return rows.map((row) => narrowed(row, isRow, 'a session row'));
  }

  /** Are there sessions, archived ones too, in a folder written exactly like this? Plain terminals are not sessions. */
  private folderHasSessions(folder: string): boolean {
    return this.deps.buildProjectsFromCache(true).some((entry) => entry.projectPath === folder && entry.sessions.some((session) => session.type !== 'terminal'));
  }

  /** A session's last messages, none before it has a transcript. A read error is thrown: its text may show a path, so the core only logs it. */
  private async readLastMessages(sessionId: string, count: number) {
    return { messages: await this.deps.readMessages(sessionId, count, (entries, n, cli) => lastMessages(entries.filter(isEntry), n, cli)) };
  }

  /** A live session as session-states.ts shows it, by its current id, or null. */
  private liveStateOf(id: string) {
    return this.deps.sessionStates(this.deps.activeSessions).find((session) => session.sessionId === id) ?? null;
  }

  /** The same, when it is an agent's and runs. */
  private runningStateOf(id: string) {
    const state = this.liveStateOf(id);
    return state && !state.exited && state.type === 'cli' ? state : null;
  }

  /** Can a running session read its squad's messages: does it have Axiboard's tools now? */
  private sessionHasTools(id: string): boolean {
    const state = this.runningStateOf(id);
    if (!state || !this.folderSettings.settingsFor(state.projectPath).agentSessions) return false;
    // Claude's and Codex's token stops working when the session ends, or the server moves to another port.
    return state.runtime === 'opencode' ? this.opencode.hasTools(id) : !!this.deps.db.getMeta(id)?.controlTokenHash;
  }

  /** What squad-delivery.ts needs to know of a session, by its current id. */
  private deliveryState(id: string) {
    const state = this.runningStateOf(id);
    if (!state) return { live: false };
    const isAtWork = state.busy || state.subagents;
    return {
      // Not ready either while its CLI waits for a post-create command (worktree-setup.ts).
      live: true,
      busy: awaitsPostCreate(id, isAtWork) || isAtWork,
      attention: state.attention,
      exited: false,
      channel: state.runtime === 'opencode' ? 'api' : 'terminal',
    };
  }

  /** Whether a session can take a wake line may have changed, or its id has. */
  private wakeOn(channel: string, [id, newId]: unknown[] = []): void {
    if (channel === 'session-detected' || channel === 'session-forked') {
      this.delivery.rekey(String(id), String(newId));
      this.delivery.onStateChange(String(newId));
    } else if (DELIVERY_EVENTS.has(channel)) {
      this.delivery.onStateChange(String(id));
    }
  }
}
