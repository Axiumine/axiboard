// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session started under a temporary id (Codex, OpenCode, a Claude fork)
// gets its real one when its transcript, or its database row, turns up.
// Moved from main.js unchanged; main.js's state is read through `get` when
// these run, so it may be declared after this is made.

import type * as FsModule from 'fs';
import type * as PathModule from 'path';
import { isObject, present } from '../../common/unknown-values';

interface LaunchSignals {
  sessionId: string;
  originator?: string | null;
  [field: string]: unknown;
}

/** What a transcript that matches a launch says: the session it wrote, at least. */
function isLaunchSignals(value: unknown): value is LaunchSignals {
  return isObject(value) && typeof value.sessionId === 'string';
}

interface PendingLaunchInfo {
  spawnedAt: number;
  tag?: string | null;
  [field: string]: unknown;
}

interface PendingSession {
  runtime?: string;
  exited?: boolean;
  pendingLaunch?: PendingLaunchInfo | null;
  realSessionId?: string;
  projectId?: string | null;
  pty?: { relabel?(labels: Record<string, string>): void } | null;
}

interface LaunchHarness {
  id: string;
  folderPrefix?: string | null;
  watchPaths?: unknown;
  matchesLaunch?(signals: unknown, launch: PendingLaunchInfo): boolean;
  readLaunchSignals(fileOrId: string): unknown;
  listFolders(): string[];
  folderPath(folder: string): string;
  listTranscripts(dir: string): string[];
}

interface Log {
  info(...args: unknown[]): void;
  error(...args: unknown[]): void;
}

export interface PendingLaunchDeps {
  activeSessions: Map<string, PendingSession>;
  getHarness(id?: string): LaunchHarness;
  DEFAULT_HARNESS: string;
  PROJECTS_DIR: string;
  fs: Pick<typeof FsModule, 'statSync'>;
  path: Pick<typeof PathModule, 'join'>;
  log: Log;
  emit(channel: string, ...args: unknown[]): void;
  dbModule: {
    rekeyScheduleSession(from: string, to: string): void;
    rekeySessionLaunch(from: string, to: string): void;
  };
  claimSessionId(id: string): void;
  isSessionIdClaimed(id: string): boolean;
  rekeyMcpServer(from: string, to: string): void;
  moveSessionAssignment(from: string, to: string): void;
  rekeyPlanLinks(from: string, to: string): void;
}

export function createPendingLaunch(get: () => PendingLaunchDeps) {
  /**
   * Adopt a just-written transcript as the real identity of a pending session.
   *
   * A harness that cannot be told its session id up front (codex) is launched
   * under a temporary uuid. When its transcript appears, the session is re-keyed
   * onto the real id — everything downstream (terminal data, exit, the renderer's
   * sidebar row) follows session.realSessionId, exactly as fork detection does.
   */
  function resolvePendingLaunches(candidatePaths: readonly string[], harnessId: string | null = null): void {
    const {
      activeSessions, getHarness, log, emit, dbModule, claimSessionId, isSessionIdClaimed,
      rekeyMcpServer, moveSessionAssignment, rekeyPlanLinks,
    } = get();
    for (const [tempId, session] of [...activeSessions]) {
      if (session.exited || !session.pendingLaunch || session.realSessionId) continue;
      const harness = getHarness(session.runtime);
      if (!harness.matchesLaunch) continue;
      // Candidates are one CLI's: a path, or an id for a database CLI.
      if (harnessId && harness.id !== harnessId) continue;

      for (const filePath of candidatePaths) {
        const signals = harness.readLaunchSignals(filePath);
        if (!harness.matchesLaunch(signals, session.pendingLaunch) || !isLaunchSignals(signals)) continue;
        // Another live session already owns this transcript, or one was given it
        // earlier in this run (and may have exited since).
        if (activeSessions.has(signals.sessionId) || isSessionIdClaimed(signals.sessionId)) continue;

        const realId = signals.sessionId;
        claimSessionId(realId);
        log.info(`[launch-detect] ${tempId} → ${realId} (originator=${signals.originator || 'none'})`);
        session.realSessionId = realId;
        session.pendingLaunch = null;
        activeSessions.delete(tempId);
        activeSessions.set(realId, session);
        // A Claude fork's IDE server was started under the launch id.
        rekeyMcpServer(tempId, realId);
        // In herdr-core the labels say which session this is on the next start.
        session.pty?.relabel?.({ sid: realId, pendingTag: '', pendingSpawnedAt: '' });
        if (session.projectId) {
          try {
            moveSessionAssignment(tempId, realId);
            rekeyPlanLinks(tempId, realId);
          } catch (err) { log.error('[projects] assignment move failed', err); }
        }
        try { dbModule.rekeyScheduleSession(tempId, realId); } catch (err) { log.error('[schedule] rekey failed', err); }
        // Who launched it, its squad and its token follow it, and so do its children.
        try { dbModule.rekeySessionLaunch(tempId, realId); } catch (err) { log.error('[session-control] launch rekey failed', err); }
        emit('session-detected', tempId, realId);
        break;
      }
    }
  }

  /**
   * Look through every folder a pending session could have landed in.
   *
   * Only the folders that changed since the launch are worth reading, which in
   * practice is today's date directory.
   */
  function sweepPendingLaunches(): void {
    const { activeSessions, getHarness, PROJECTS_DIR, fs, path } = get();
    const roots = new Map<LaunchHarness, number>(); // harness → earliest spawn time still waiting
    for (const session of activeSessions.values()) {
      if (session.exited || !session.pendingLaunch || session.realSessionId) continue;
      const h = getHarness(session.runtime);
      if (!h.matchesLaunch) continue;
      const at = session.pendingLaunch.spawnedAt;
      roots.set(h, Math.min(roots.get(h) ?? at, at));
    }

    for (const [h, since] of roots) {
      if (h.watchPaths) { resolvePendingLaunches(pendingLaunchTags(h), h.id); continue; }
      const candidates: string[] = [];
      // Claude's folders live under the injected PROJECTS_DIR, not its own root.
      const dirs = h.folderPrefix
        ? h.listFolders().map(f => h.folderPath(f.slice(present(h.folderPrefix, 'folder prefix').length)))
        : h.listFolders().map(f => path.join(PROJECTS_DIR, f));
      for (const dir of dirs) {
        for (const filePath of h.listTranscripts(dir)) {
          try {
            if (fs.statSync(filePath).mtimeMs >= since - 60000) candidates.push(filePath);
          } catch {}
        }
      }
      resolvePendingLaunches(candidates);
    }
  }

  /**
   * The ids a database CLI's pending launches were started on: its candidates,
   * since its sessions have no file to turn up.
   */
  function pendingLaunchTags(h: { id: string }): string[] {
    const { activeSessions, DEFAULT_HARNESS } = get();
    const tags: string[] = [];
    for (const session of activeSessions.values()) {
      if (session.exited || session.realSessionId || !session.pendingLaunch?.tag) continue;
      if ((session.runtime || DEFAULT_HARNESS) === h.id) tags.push(session.pendingLaunch.tag);
    }
    return tags;
  }

  /** Is any session still waiting for its transcript to appear? */
  function hasPendingLaunches(): boolean {
    const { activeSessions } = get();
    for (const session of activeSessions.values()) {
      if (!session.exited && session.pendingLaunch && !session.realSessionId) return true;
    }
    return false;
  }

  return { resolvePendingLaunches, sweepPendingLaunches, pendingLaunchTags, hasPendingLaunches };
}
