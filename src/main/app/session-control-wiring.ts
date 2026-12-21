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

import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import type { App, BrowserWindow } from 'electron';
import type { Harness } from '../harnesses/types';
import type { NotificationPage } from '../../../shared/src/notifications-model';
import type { ControlDeps, DbModule } from '../main-types';
import type { ManageSources } from '../manage/manage-types';
import { createSessionTextIndex } from '../manage/session-text-index';
import { newMessageId } from '../opencode-sessions';
import type { createOpencodeTools } from '../opencode-tools';
import { lastMessages, type createSessionControl, type SessionControl } from '../session-control';
import type { createMcpHttpServer, createRpcHandler } from '../session-control-mcp';
import type { ControlTokens, createControlTokens } from '../session-control-tokens';
import type { SessionAlert } from '../session-alerts';
import type { sessionStates } from '../session-states';
import type { createSquadDelivery } from '../squad-delivery';
import type { createSquadStore, SquadStore } from '../squad-store';
import { WorktreeSettings } from '../worktree-settings';
import type { PlaceAsker } from './place-asker';
import { SessionToolsServer, type SessionToolsServerDeps } from './session-tools-server';
import { createTypeIntoSession } from './terminal-io';

type OpencodeToolsOptions = Parameters<typeof createOpencodeTools>[0];
/** rekey is also handed a 'session-detected' event's arguments as they come (old id, new id). */
type OpencodeTools = ReturnType<typeof createOpencodeTools> & { rekey(...args: unknown[]): void };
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
  app: Pick<App, 'getVersion'>;
  log: { info(...args: unknown[]): void; warn(...args: unknown[]): void; error(...args: unknown[]): void };
  db: DbModule;
  projects: typeof import('../projects');
  sessionStates: typeof sessionStates;
  launcher: unknown;
  emit: (channel: string, ...args: unknown[]) => void;
  addSink: (sink: Sink) => unknown;
  settingsFor: ControlDeps['settingsFor'];
  getHarness: (runtime: string | null | undefined) => Harness;
  isCliEnabled: ControlDeps['isCliEnabled'];
  /** What the agents did (app/activity-wiring.ts). */
  activity: ManageSources['activity'];
  /** The app's own handler of a channel, as a window calls it (ipc-registry.ts). */
  ask: (channel: string, ...args: unknown[]) => unknown;
  taskManager: { listProcesses(): { projectPath: string; label: string }[] };
  places: Pick<PlaceAsker, 'inFront'>;
  mainWindow: () => BrowserWindow | null;
  notices: () => { ready: string[] };
  alerts: () => SessionAlert[];
  notify: ControlDeps['notify'];
  createWorktree: (projectId: string, spec: Record<string, unknown>) => unknown;
  buildProjectsFromCache: (showArchived: boolean) => { projectPath: string; sessions: { type?: string }[] }[];
  /** A conversation's last entries, folded into `count` messages (transcript-reads.ts). */
  readMessages: <T>(sessionId: string, count: number, fold: (entries: unknown[], count: number, cli: string) => T[]) => Promise<T[]>;
  /** Claude Code's config files, one for each account, and its answer for a folder about CLAUDE.md imports (claude-trust.ts). */
  claudeConfigFiles: () => string[];
  copyIncludesDecision: (from: string, to: string, options: { file: string }) => Promise<unknown>;
}

// What may change whether a session can take a wake line now.
const DELIVERY_EVENTS = new Set(['cli-busy-state', 'cli-subagent-state', 'terminal-notification', 'process-exited']);

export class SessionControlWiring {
  readonly squads: SquadStore;
  readonly delivery: ReturnType<typeof createSquadDelivery>;
  readonly control: SessionControl;
  readonly tokens: ControlTokens;
  readonly opencode: OpencodeTools;
  /** The MCP server, and what each session gets to reach it. */
  readonly server: SessionToolsServer;
  private readonly deps: SessionControlWiringDeps;
  /** The settings that apply in a folder, also in a worktree a session was started in. */
  private readonly folderSettings: WorktreeSettings<ReturnType<ControlDeps['settingsFor']>>;

  constructor(deps: SessionControlWiringDeps) {
    const { make, db, log, addSink, app } = deps;
    this.deps = deps;
    this.folderSettings = new WorktreeSettings(deps);
    const appVersion = app.getVersion();
    this.squads = make.createSquadStore({ dir: path.join(db.DATA_DIR, 'squads') });
    this.delivery = this.makeDelivery();
    this.control = make.createSessionControl(this.controlDeps());
    // Every event from the start of the app, not from when the server runs.
    addSink((channel, args) => this.control.onLiveEvent(channel, args));
    addSink((channel, args) => { this.wakeOn(channel, args); });
    this.tokens = make.createControlTokens({ db });
    const server = make.createMcpHttpServer({ control: this.control, tokens: this.tokens, log, appVersion });
    this.opencode = make.createOpencodeTools(this.opencodeOptions(make.createRpcHandler({ control: this.control, log, appVersion })));
    addSink((channel, args) => {
      if (channel === 'session-detected') this.opencode.rekey(...args);
    });
    this.server = new SessionToolsServer({ ...deps, settingsFor: this.folderSettings.settingsFor, server, tokens: this.tokens, opencode: this.opencode });
  }

  // --- What the parts ask of the app ---

  /** Typed into Claude's and Codex's terminal; sent to OpenCode through its service, never typed there. */
  private makeDelivery(): ReturnType<typeof createSquadDelivery> {
    const { activeSessions, make } = this.deps;
    return make.createSquadDelivery({
      stateOf: id => this.deliveryState(id),
      write: createTypeIntoSession(() => ({ activeSessions })).typeIntoSession,
      confirmIdle: async id => (await this.opencode.state(id)) === 'idle',
      sendPrompt: (id, line, messageId) => this.opencode.prompt(id, line, messageId as string),
      findPrompt: (id, messageId) => this.opencode.findPrompt(id, messageId as string),
      newMessageId,
    });
  }

  private controlDeps(): ControlDeps {
    const { activeSessions, db, isCliEnabled, launcher, log, notify, projects, sessionStates: statesOf } = this.deps;
    return {
      launcher: launcher as ControlDeps['launcher'],
      db,
      projects: {
        listProjects: () => db.listProjects(),
        listProjectFolders: id => db.listProjectFolders(id),
        listTracks: id => db.listTracks(id),
        listSchedules: () => projects.listSchedules(),
        createSchedule: spec => projects.createSchedule(spec),
        resolveScheduleContext: projects.resolveScheduleContext as unknown as ControlDeps['projects']['resolveScheduleContext'],
        isInside: projects.isInside,
        listProjectSessions: (id, archived) => this.projectSessionRows(id, archived),
        hasSessions: folder => this.folderHasSessions(folder),
      },
      liveStates: () => statesOf(activeSessions) as ReturnType<ControlDeps['liveStates']>,
      liveState: id => this.liveStateOf(id) as ReturnType<ControlDeps['liveState']>,
      readTail: (id, count) => this.readLastMessages(id, count),
      // The Stop button's own (ipc/sessions.ts).
      stopSession: id => Promise.resolve(this.deps.ask('stop-session', id) as ReturnType<ControlDeps['stopSession']>),
      // What OpenCode's service says a session does, for the waits, and the stop there of
      // one whose terminal has closed (opencode-tools.ts).
      agentState: id => this.opencode.state(id),
      stopEnded: (id, folder) => this.opencode.stopEnded(id, folder),
      settingsFor: this.folderSettings.settingsFor, isCliEnabled, log, notify,
      newId: () => randomUUID(),
      squads: this.squads,
      wake: (id, line) => { this.delivery.enqueue(id, line); },
      hasTools: id => this.sessionHasTools(id),
      createWorktree: (projectId, spec) => this.createWorktree(projectId, spec),
      carryClaudeAnswers: (from, to) => this.carryClaudeAnswers(from, to),
      // read_plan and update_plan: the projects' plans in the database (plan-store.ts).
      plans: projects.planTools(),
      app: this.sources(),
    };
  }

  /** What the tools that look at Axiboard itself read of it (manage/). */
  private sources(): ManageSources {
    const { activity, alerts, ask, db, mainWindow, notices, places, projects, taskManager } = this.deps;
    let find: ReturnType<typeof createSessionTextIndex> | null = null;
    return {
      ask, alerts, activity,
      unread: () => notices().ready,
      place: () => places.inFront(mainWindow()),
      now: () => Date.now(),
      runningTasks: () => taskManager.listProcesses(),
      schedules: () => projects.listSchedules().map(schedule => ({ ...schedule, paused: projects.schedulePausedReason(schedule as unknown as Parameters<typeof projects.schedulePausedReason>[0]) })),
      notifications: () => (ask('get-notifications', 'unread') as NotificationPage).items,
      findText(query) {
        find ??= createSessionTextIndex(db.database);
        return find(query);
      },
    };
  }

  private opencodeOptions(handleRpc: unknown): OpencodeToolsOptions {
    const { activeSessions, db, emit, getHarness, log } = this.deps;
    return {
      dataDir: db.DATA_DIR,
      home: os.homedir(),
      harness: () => getHarness('opencode') as Harness & ReturnType<OpencodeToolsOptions['harness']>,
      handleRpc,
      checkCaller: id => this.control.checkCaller(id),
      settingsFor: folder => this.folderSettings.settingsFor(folder),
      sessions: activeSessions,
      emit,
      texts: { has: id => !!db.getMeta(id)?.opencodeText, set: (id, written) => { db.setOpencodeText(id, written); } },
      log,
    };
  }

  /** A worktree for a session, made as the Worktrees tab makes one; the folder it comes from gives it its settings. */
  private async createWorktree(projectId: string, spec: Record<string, unknown>) {
    const made = await this.deps.createWorktree(projectId, spec) as Awaited<ReturnType<ControlDeps['createWorktree']>>;
    if (!made.error) this.folderSettings.remember(made.worktree.path, spec.repoPath as string);
    return made;
  }

  /** The sessions the Sessions tab shows in a project, its tracks' too. */
  private projectSessionRows(projectId: string, archived = false): ReturnType<ControlDeps['projects']['listProjectSessions']> {
    const node = this.deps.projects.buildProjectTree(archived).projects.find(project => project.id === projectId);
    const rows = node ? [...node.sessions, ...node.tracks.flatMap(track => track.sessions)] : [];
    return rows as unknown as ReturnType<ControlDeps['projects']['listProjectSessions']>;
  }

  /** Are there sessions, archived ones too, in a folder written exactly like this? Plain terminals are not sessions. */
  private folderHasSessions(folder: string): boolean {
    return this.deps.buildProjectsFromCache(true)
      .some(entry => entry.projectPath === folder && entry.sessions.some(session => session.type !== 'terminal'));
  }

  /** A session's last messages, none before it has a transcript. A read error is thrown: its text may show a path, so the core only logs it. */
  private async readLastMessages(sessionId: string, count: number) {
    return { messages: await this.deps.readMessages(sessionId, count, (entries, n, cli) => lastMessages(entries as Parameters<typeof lastMessages>[0], n, cli)) };
  }

  /** A live session as session-states.ts shows it, by its current id, or null. */
  private liveStateOf(id: string) {
    return this.deps.sessionStates(this.deps.activeSessions).find(session => session.sessionId === id) ?? null;
  }

  /** The same, when it is an agent's and runs. */
  private runningStateOf(id: string) {
    const state = this.liveStateOf(id);
    return state && !state.exited && state.type === 'cli' ? state : null;
  }

  /** Can a running session read its squad's messages: does it have Axiboard's tools now? */
  private sessionHasTools(id: string): boolean {
    const state = this.runningStateOf(id);
    if (!state || !this.folderSettings.settingsFor(state.projectPath as string).agentSessions) return false;
    // Claude's and Codex's token stops working when the session ends, or the server moves to another port.
    return state.runtime === 'opencode' ? this.opencode.hasTools(id) : !!this.deps.db.getMeta(id)?.controlTokenHash;
  }

  /** What squad-delivery.ts needs to know of a session, by its current id. */
  private deliveryState(id: string) {
    const state = this.runningStateOf(id);
    if (!state) return { live: false };
    return {
      live: true, busy: state.busy || state.subagents, attention: state.attention, exited: false,
      channel: state.runtime === 'opencode' ? 'api' : 'terminal',
    };
  }

  /** Whether a session can take a wake line may have changed, or its id has. */
  private wakeOn(channel: string, [id, newId]: unknown[] = []): void {
    if (channel === 'session-detected' || channel === 'session-forked') {
      this.delivery.rekey(id as string, newId as string);
      this.delivery.onStateChange(newId as string);
    } else if (DELIVERY_EVENTS.has(channel)) {
      this.delivery.onStateChange(id as string);
    }
  }

  /**
   * Gives the folder a new Claude session starts in the answer Claude Code keeps
   * for its caller's folder about external CLAUDE.md imports (claude-trust.ts),
   * so that it does not ask again there. Never throws.
   */
  private async carryClaudeAnswers(from: string, to: string): Promise<void> {
    const { claudeConfigFiles, copyIncludesDecision, log } = this.deps;
    for (const file of claudeConfigFiles()) {
      const { error, keys = [] } = await copyIncludesDecision(from, to, { file }) as { error?: string; keys?: string[] };
      if (error) log.warn(`[trust] could not carry Claude Code's answer about CLAUDE.md imports: ${error}`);
      else if (keys.length) log.info(`[trust] Claude Code's answer about CLAUDE.md imports now also applies to ${keys.join(', ')}`);
    }
  }
}
