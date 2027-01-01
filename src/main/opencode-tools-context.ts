// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the parts of OpenCode's tools (opencode-tools.ts) share: their types, the state of one run of the
// app, and how a session, its caller and its service's connection are found.

import type { createOpencodeService } from './opencode-service';
import { createOpencodeSessions } from './opencode-sessions';
import { createOpencodeCaller } from './opencode-caller';
import type { CallerOfResult } from './opencode-caller';
import type { createOpencodeMcpHost } from './opencode-mcp-host';
import type { createOpencodeGraph } from './opencode-graph';
import type { PrepareLink, PrepareOptions, PrepareResult, Timers } from './opencode-launch';

export interface Log {
  info: (...args: unknown[]) => void;
  warn: (...args: unknown[]) => void;
  error: (...args: unknown[]) => void;
}

// The modules of OpenCode's service, sessions, MCP host and graph are typed on their own:
// what is used of the host and the graph is described by these minimal interfaces.
export type ServiceLike = ReturnType<typeof createOpencodeService>;
export type SessionsLike = ReturnType<typeof createOpencodeSessions>;
export type StopResult = Awaited<ReturnType<SessionsLike['stop']>>;
export type HostOptions = Parameters<typeof createOpencodeMcpHost>[0];

export interface HostLike {
  retain: (directory: string, holder: string) => string | null;
  release: (folder: string, holder: string) => void;
  ready: (folder: string) => Promise<boolean>;
  serverName: (folder: string) => string | null | undefined;
  close: () => void;
}

export interface GraphLike {
  ensure: (folder: string, graph: unknown) => Promise<unknown>;
  release: (folder: string) => void;
  remove: (folder: string) => void;
  close: () => void;
}

export interface Link {
  service: ServiceLike;
  sessions: SessionsLike;
  host: HostLike;
  graph: GraphLike;
  isTold: boolean;
}

/** What a session of the app has, once it is an OpenCode session (see the top of opencode-tools.ts). */
export interface OpencodeOwn {
  openCodeId: string;
  key: string;
  holder: string;
  stateHome: string;
  folders: string[];
  tools: boolean;
  hasText: boolean;
  launchFolder: string | null;
  canHaveTools: boolean;
  isMoving: boolean;
  isTooOld: boolean;
  ended: AbortController;
  usesModel: boolean;
  graph: unknown;
  graphFolder: string | null;
}

/** The part of the app's session (main.js activeSessions) that is used here. */
export interface ToolsSession {
  exited?: boolean;
  runtime?: string;
  realSessionId?: string;
  projectPath: string;
  pendingLaunch?: { tag?: string } | null;
  opencode?: OpencodeOwn | null;
  pty?: { relabel?: (labels: Record<string, string>) => void };
}

export type LiveSession = ToolsSession & { opencode: OpencodeOwn };

export interface OpencodeToolsOptions {
  dataDir: string;
  home: string;
  env?: NodeJS.ProcessEnv;
  platform?: string;
  harness: () => { parentSessionId: (id: string) => string | null | undefined; sessionFolder: (id: string) => string | null | undefined };
  handleRpc: unknown;
  checkCaller: (callerId: string) => CallerOfResult;
  settingsFor: (folder: string) => { agentSessions?: unknown };
  sessions: Map<string, ToolsSession>;
  emit: (event: string, ...args: unknown[]) => void;
  texts: { has: (openCodeId: string) => unknown; set: (openCodeId: string, written: boolean) => void };
  log: Log;
  timers?: Timers;
  realpath?: (folder: string) => string;
  WebSocket?: HostOptions['WebSocket'];
  makeService?: (options: { stateHome: string; log: Log }) => ServiceLike;
  makeHost?: (options: HostOptions) => HostLike;
  makeGraph?: (options: Parameters<typeof createOpencodeGraph>[0]) => GraphLike;
  prepare?: (options: PrepareOptions, deps: { timers: Timers; realpath: (folder: string) => string; connect: (stateHome: string) => PrepareLink }) => Promise<PrepareResult>;
  hasRegistration?: (stateHome: string) => boolean;
  hasGraph?: (folder: string) => boolean;
  hadAgent?: (openCodeId: string) => boolean;
  moreInstructions?: (key: string) => Promise<string>;
}

/** One run of the tools: the options with their defaults, and what the app holds meanwhile. */
export type ToolsContext = Required<Omit<OpencodeToolsOptions, 'moreInstructions'>> & {
  name: string;
  launchDir: string;
  defaultStateHome: string;
  /** state folder → { service, sessions, host, graph, isTold } */
  links: Map<string, Link>;
  /** OpenCode id → where its launch script said its service is, for a stop after its end */
  stateHomes: Map<string, string>;
  /** For a stop after a session's end: the OpenCode id of a key it ended under (a new one keeps its first key until its re-key). */
  endedIds: Map<string, string>;
  isClosed: boolean;
  holders: number;
  /** What opencode-tools.ts says and waits, for its parts. */
  needVersion: string;
  stopDeadlineMs: number;
  /** The text a session gets with the tools, which are under `name` in its folder; the app's own name when it has none. */
  textFor: (own: OpencodeOwn, name: string | null | undefined) => Promise<string>;
  caller: ReturnType<typeof createOpencodeCaller>;
};

export function realOrNull(ctx: ToolsContext, folder: string): string | null {
  try {
    return ctx.realpath(folder);
  } catch {
    return null;
  }
}

/** The session's folder, real where it can be told. */
export const folderOf = (ctx: ToolsContext, session: ToolsSession): string => realOrNull(ctx, session.projectPath) ?? session.projectPath;

export const isOpen = (session: ToolsSession | null | undefined): session is ToolsSession => !!session && !session.exited && session.runtime === 'opencode';
const currentId = (session: ToolsSession, key: string): string => session.realSessionId || key;

export function liveSessions(ctx: ToolsContext): LiveSession[] {
  return [...new Set(ctx.sessions.values())].filter((session): session is LiveSession => isOpen(session) && !!session.opencode);
}

/** The open OpenCode session that has this id now, as its key or its real id. */
export function sessionWith(ctx: ToolsContext, id: string): ToolsSession | null {
  const keyed = ctx.sessions.get(id);
  if (isOpen(keyed)) return keyed;
  return [...ctx.sessions.values()].find((session) => isOpen(session) && session.realSessionId === id) || null;
}

/** Who calls, from the sessions that are open. */
export function callerFor(ctx: Omit<ToolsContext, 'caller'>): ToolsContext {
  const made: ToolsContext = Object.assign(ctx, {
    caller: createOpencodeCaller({
      parentOf: (id: string) => made.harness().parentSessionId(id),
      folderOf: (id: string) => sessionWith(made, id)?.opencode?.folders ?? [],
      liveSession(key: string) {
        const session = sessionWith(made, key);
        return session ? { callerId: currentId(session, key), projectPath: session.projectPath } : null;
      },
      enabledFor: (folder: string) => !!made.settingsFor(folder).agentSessions,
    }),
  });
  return made;
}

/** Who calls, then the core's own check, with the id the session has now. */
function resolveCaller(ctx: ToolsContext, meta: unknown, folder: string): CallerOfResult {
  const found = ctx.caller.callerOf(meta, folder);
  return found.ok ? ctx.checkCaller(found.callerId) : found;
}

export function linkFor(ctx: ToolsContext, stateHome: string): Link {
  let link = ctx.links.get(stateHome);
  if (!link) {
    const { handleRpc, name, WebSocket, realpath, timers, log } = ctx;
    const service = ctx.makeService({ stateHome, log });
    const host = ctx.makeHost({ service, handleRpc, callerOf: (meta, folder) => resolveCaller(ctx, meta, folder), name, WebSocket, realpath, timers, log });
    const graph = ctx.makeGraph({ service, registered: ctx.hasGraph, realpath, timers, log });
    link = { service, sessions: createOpencodeSessions({ service, timers }), host, graph, isTold: false };
    ctx.links.set(stateHome, link);
  }
  return link;
}

/** Once for each service: its OpenCode cannot have the tools. Its sessions connect nothing more. */
export function tooOld(ctx: ToolsContext, link: Link, session: ToolsSession): void {
  if (session.opencode) session.opencode.isTooOld = true;
  if (link.isTold) return;
  link.isTold = true;
  ctx.log.info(`[opencode] ${ctx.needVersion}`);
  const key = [...ctx.sessions].find(([, value]) => value === session)?.[0];
  if (key) ctx.emit('terminal-notification', currentId(session, key), ctx.needVersion, null);
}
