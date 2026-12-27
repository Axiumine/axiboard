// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The life of the MCP server that gives the sessions Axiboard's tools
// (session-control-mcp.ts): its start on the port it had, its stop for good,
// and what each Claude or Codex session gets to reach it and loses when it
// ends, a token and, for Claude, a config file (session-mcp-config.ts).

import type { DbModule, MainSession, McpGraphArg, SessionTools } from '../main-types';
import { isClientSession } from '../external/client-id';
import type { createMcpHttpServer } from '../session-control-mcp';
import type { ControlTokens } from '../session-control-tokens';
import { newLaunchId, removeLaunchFiles, removeSessionMcpFiles, sessionMcpOptions, withoutToken } from '../session-mcp-config';
import { isWhole, messageIn } from '../../common/unknown-values';

export interface SessionToolsServerDeps {
  server: Pick<ReturnType<typeof createMcpHttpServer>, 'start' | 'stop' | 'url'>;
  tokens: ControlTokens;
  opencode: { removeOldLaunches(): void; close(): void; exited(session: MainSession): void };
  db: Pick<DbModule, 'getMeta' | 'setControlTokenHash' | 'clearControlTokenHash' | 'clearControlTokenHashes'>;
  log: { error(...args: unknown[]): void };
  activeSessions: Map<string, MainSession>;
  getSetting: (key: string) => unknown;
  setSetting: (key: string, value: unknown) => void;
  settingsFor: (folder: string) => { agentSessions?: boolean };
  /** Where the sessions' own MCP configs are. */
  mcpDir: () => string;
  /** Over when the sessions herdr-core kept are known. */
  sessionsReady: () => Promise<unknown>;
  /** The ids of what herdr-core may have been running when the app started, or null when they are not all known. */
  keptSessionIds: () => string[] | null;
  isQuitting: () => boolean;
}

// The sessions herdr-core keeps running know only the port they started with.
const PORT_KEY = 'agentSessions:port';
// OpenCode does not get its tools when it starts.
export const CLIS_WITH_TOOLS = new Set(['claude', 'codex']);

const isPort = (value: unknown): value is number => isWhole(value) && value >= 1 && value <= 65535;
const isText = (value: unknown): value is string => typeof value === 'string';

export class SessionToolsServer {
  /**
   * What the closing of the last window stopped, until its exit comes. These
   * sessions have left activeSessions, and the app may quit before their exits.
   */
  readonly stoppedSessions = new Set<MainSession>();
  private readonly deps: SessionToolsServerDeps;
  private stopped = false; // for good, when the app quits

  constructor(deps: SessionToolsServerDeps) {
    this.deps = deps;
  }

  private savedPort(): number | null {
    const port = this.deps.getSetting(PORT_KEY);
    return isPort(port) ? port : null;
  }

  /** Start the server, on the same port as last time if it is free, once the sessions herdr-core kept are known. Never rejects. */
  async start(): Promise<void> {
    const { log, opencode, server, sessionsReady } = this.deps;
    try {
      await sessionsReady();
      if (this.stopped) return;
      this.removeEndedFiles();
      opencode.removeOldLaunches();
      const savedPort = this.savedPort();
      const port = await server.start(savedPort ?? 0);
      if (!this.hasStopped()) {
        this.keepPort(port, savedPort);
        return;
      }
    } catch (err) {
      if (!this.stopped) log.error('[session-control] the MCP server could not start', err);
    }
    // It may be open: the app is quitting, or its port could not be kept. It stops
    // listening at once, and whoever waits for this start must not wait for its connections.
    void server.stop();
  }

  /** Read again after a wait, when a stop may have come. */
  private hasStopped(): boolean {
    return this.stopped;
  }

  /**
   * Sessions that are still running go on sending their tokens to the old port,
   * where another program may listen now: none of those tokens may work on the
   * new one. This runs before any request, because nothing else can run between
   * the start of the server and this. If any of it fails, the server must stop:
   * the old tokens would work, or the next start would not know of this port.
   */
  private keepPort(port: number, savedPort: number | null): void {
    if (port === savedPort) return;
    if (savedPort !== null) this.deps.db.clearControlTokenHashes();
    this.deps.setSetting(PORT_KEY, port);
  }

  /** For the quit, which does not wait for it. Nothing starts the server again, not even a start in progress. */
  stop(): void {
    this.stopped = true;
    void this.deps.server.stop();
    this.deps.opencode.close();
  }

  /**
   * Remove the files of sessions that ended while the app was closed. Only at the
   * start, before the server runs: a launch that makes a file waits for that, so
   * there can be no new file here. Without every id from herdr-core, nothing says
   * which processes still use theirs: all stay.
   */
  private removeEndedFiles(): void {
    const { activeSessions, keptSessionIds, log, mcpDir } = this.deps;
    const kept = keptSessionIds();
    if (!kept) return;
    const open = [...activeSessions].flatMap(([id, session]) => [id, session.realSessionId, session.tools?.launchId]);
    try {
      removeSessionMcpFiles(mcpDir(), [...kept, ...open].filter(isText));
    } catch (err) {
      log.error('[session-control] could not remove the files of ended sessions', err);
    }
  }

  /**
   * Give a session that is about to start Axiboard's tools. Returns null when
   * it starts without them, or
   *   options, env  for its CLI (session-mcp-config.ts); Codex's token is in `env`
   *   token         only to keep it out of an error
   *   tools         what endTools needs when the session ends, or does not start:
   *                 { launchId, tokenHash }. Claude's file has the launch's id,
   *                 and the token is known by its hash, so that neither depends
   *                 on the session's id, which may change. Codex has no file
   *
   * One that an app outside Axiboard asked for never has them (external/).
   *
   * Nothing here may keep a session from starting. After an error, what was made
   * is undone, and it starts without the tools.
   */
  readonly giveTools = (sessionId: string, { harnessId, projectPath, graph, launch }: { harnessId: string; projectPath: string; graph: NonNullable<McpGraphArg>; launch?: unknown }) => {
    const { db, log, server, settingsFor, tokens } = this.deps;
    if (!CLIS_WITH_TOOLS.has(harnessId) || isClientSession(launch, db.getMeta(sessionId))) return null;
    const made = { issuing: false }; // also when the new token fails: it may have replaced the old one
    let token: string | null = null;
    try {
      const url = settingsFor(projectPath).agentSessions ? server.url() : '';
      if (!url) return null;
      const proxyBypass = harnessId === 'claude' ? new URL(url).host : '127.0.0.1';
      made.issuing = true;
      token = tokens.issue(sessionId);
      return { ...this.optionsFor(sessionId, { harnessId, url, token, graph }), token, proxyBypass };
    } catch (err) {
      log.error(`[session-control] ${sessionId} starts without Axiboard's tools: ${withoutToken(messageIn(err), token)}`);
    }
    try {
      if (made.issuing) db.setControlTokenHash(sessionId, null);
    } catch (err) {
      log.error(`[session-control] could not undo the token of ${sessionId}`, err);
    }
    return null;
  };

  /** What a session's CLI starts with to reach the server with its token, and what ends with it. */
  private optionsFor(sessionId: string, { harnessId, url, token, graph }: { harnessId: string; url: string; token: string; graph: NonNullable<McpGraphArg> }) {
    const tokenHash = this.deps.db.getMeta(sessionId)?.controlTokenHash;
    const dir = this.deps.mcpDir();
    const launchId = harnessId === 'claude' ? newLaunchId(dir, sessionId) : null;
    // The file comes last: nothing after it can fail.
    const { env, ...options } = sessionMcpOptions({ harnessId, url, token, graph, dir, sessionId: launchId ?? '' });
    return { options, env, tools: { launchId, tokenHash } };
  }

  /**
   * The end of what giveTools made: the token stops working and the file is
   * removed. They are only this process's, also when the same session has been
   * started again. Never throws. While the app quits, the database may already be
   * closed: what is left there is of no use to anybody.
   */
  readonly endTools = (tools: SessionTools | null | undefined): void => {
    if (!tools) return;
    const { db, isQuitting, log, mcpDir } = this.deps;
    const steps = [
      () => {
        db.clearControlTokenHash(tools.tokenHash);
      },
      () => {
        if (tools.launchId) removeLaunchFiles(mcpDir(), tools.launchId);
      },
    ];
    for (const step of steps) {
      try {
        step();
      } catch (err) {
        if (!isQuitting()) log.error("[session-control] could not remove a session's token or file", err);
      }
    }
  };

  /**
   * End a session's tools, at its exit or at the quit, whichever comes first. Only
   * once: after that, another process may have a file with the same name.
   */
  readonly endSessionTools = (session: MainSession): void => {
    this.stoppedSessions.delete(session);
    const { tools } = session;
    session.tools = null;
    this.endTools(tools);
    if (session.opencode) this.deps.opencode.exited(session);
  };
}
