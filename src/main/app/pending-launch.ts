// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session started under a temporary id (Codex, OpenCode, a Claude fork)
// gets its real one when its transcript, or its database row, turns up.
// Moved from main.js unchanged; main.js's state is read through `get` when
// these run, so it may be declared after this is made.

import type * as FsModule from 'fs';
import type * as PathModule from 'path';
import { agentLaunches } from '../agents/agent-launch';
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
  /** Of an agent's session: what the conversations of its process carry. */
  originTag?: string;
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

type GetDeps = () => PendingLaunchDeps;

/** A session whose transcript, or database row, has not turned up yet. */
type WaitingSession = PendingSession & { pendingLaunch: PendingLaunchInfo };

/** A CLI that can tell whether a transcript is that of a launch. */
type MatchingHarness = LaunchHarness & Required<Pick<LaunchHarness, 'matchesLaunch'>>;

function isWaiting(session: PendingSession): session is WaitingSession {
  return !session.exited && !!session.pendingLaunch && !session.realSessionId;
}

function canMatch(harness: LaunchHarness): harness is MatchingHarness {
  return !!harness.matchesLaunch;
}

/** The first of these transcripts that is this launch's and that nobody else owns. */
function transcriptOf(deps: PendingLaunchDeps, harness: MatchingHarness, launch: PendingLaunchInfo, candidatePaths: readonly string[]): LaunchSignals | null {
  const { activeSessions } = deps;
  for (const filePath of candidatePaths) {
    const signals = harness.readLaunchSignals(filePath);
    if (!harness.matchesLaunch(signals, launch) || !isLaunchSignals(signals)) continue;
    // Another live session already owns this transcript, or one was given it
    // earlier in this run (and may have exited since).
    if (activeSessions.has(signals.sessionId) || deps.isSessionIdClaimed(signals.sessionId)) continue;
    return signals;
  }
  return null;
}

/** Re-key what is stored under the temporary id onto the real one. */
function moveStored(deps: PendingLaunchDeps, tempId: string, session: PendingSession, realId: string): void {
  const { log, dbModule } = deps;
  if (session.projectId) {
    try {
      deps.moveSessionAssignment(tempId, realId);
      deps.rekeyPlanLinks(tempId, realId);
    } catch (err) {
      log.error('[projects] assignment move failed', err);
    }
  }
  try {
    dbModule.rekeyScheduleSession(tempId, realId);
  } catch (err) {
    log.error('[schedule] rekey failed', err);
  }
  // Who launched it, its squad and its token follow it, and so do its children.
  try {
    dbModule.rekeySessionLaunch(tempId, realId);
  } catch (err) {
    log.error('[session-control] launch rekey failed', err);
  }
}

/** A pending session is now known by the id of its transcript. */
function adopt(deps: PendingLaunchDeps, tempId: string, session: PendingSession, signals: LaunchSignals): void {
  const { activeSessions, log } = deps;
  const realId = signals.sessionId;
  deps.claimSessionId(realId);
  log.info(`[launch-detect] ${tempId} → ${realId} (originator=${signals.originator || 'none'})`);
  session.realSessionId = realId;
  session.pendingLaunch = null;
  activeSessions.delete(tempId);
  activeSessions.set(realId, session);
  // A Claude fork's IDE server was started under the launch id.
  deps.rekeyMcpServer(tempId, realId);
  agentLaunches.moved(tempId, realId);
  // In herdr-core the labels say which session this is on the next start.
  session.pty?.relabel?.({ sid: realId, pendingTag: '', pendingSpawnedAt: '' });
  moveStored(deps, tempId, session, realId);
  deps.emit('session-detected', tempId, realId);
}

/**
 * Adopt a just-written transcript as the real identity of a pending session.
 *
 * A harness that cannot be told its session id up front (codex) is launched
 * under a temporary uuid. When its transcript appears, the session is re-keyed
 * onto the real id — everything downstream (terminal data, exit, the renderer's
 * sidebar row) follows session.realSessionId, exactly as fork detection does.
 */
function resolveLaunches(get: GetDeps, candidatePaths: readonly string[], harnessId: string | null = null): void {
  const deps = get();
  for (const [tempId, session] of [...deps.activeSessions]) {
    if (!isWaiting(session)) continue;
    const harness = deps.getHarness(session.runtime);
    if (!canMatch(harness)) continue;
    // Candidates are one CLI's: a path, or an id for a database CLI.
    if (harnessId && harness.id !== harnessId) continue;

    const signals = transcriptOf(deps, harness, session.pendingLaunch, candidatePaths);
    if (signals) adopt(deps, tempId, session, signals);
  }
  followConversations(deps, candidatePaths, harnessId);
}

const ROLLOUT = /[\\/]rollout-[^\\/]*\.jsonl$/;

/** An agent's session that has its id, and whose process may begin another conversation (Codex's /new). */
const isFollowed = (session: PendingSession): boolean => !session.exited && !!session.originTag && !session.pendingLaunch;

/** A fork of the conversation may be a launch of the app's that still waits for it. */
function awaitsForkOf({ activeSessions }: PendingLaunchDeps, source: unknown): boolean {
  return !!source && [...activeSessions.values()].some((session) => isWaiting(session) && session.pendingLaunch.forkFrom === source);
}

function isBegunBy(deps: PendingLaunchDeps, session: PendingSession, signals: unknown): signals is LaunchSignals {
  if (!isLaunchSignals(signals) || signals.originator !== session.originTag || signals.isSubagent) return false;
  const { sessionId, forkedFrom } = signals;
  return !deps.activeSessions.has(sessionId) && !deps.isSessionIdClaimed(sessionId) && !awaitsForkOf(deps, forkedFrom);
}

/**
 * A /new in an agent's session begins a conversation that names no other, only the tag of the process: it is of the
 * same agent, with the same limits. The session keeps the id it has.
 */
function followConversations(deps: PendingLaunchDeps, candidatePaths: readonly string[], harnessId: string | null): void {
  for (const [key, session] of deps.activeSessions) {
    if (!isFollowed(session)) continue;
    const harness = deps.getHarness(session.runtime);
    if (harnessId && harness.id !== harnessId) continue;
    const current = session.realSessionId || key;
    for (const filePath of candidatePaths.filter((file) => ROLLOUT.test(file))) {
      const signals = harness.readLaunchSignals(filePath);
      if (!isBegunBy(deps, session, signals) || signals.sessionId === current) continue;
      deps.claimSessionId(signals.sessionId);
      agentLaunches.inherited(current, signals.sessionId);
    }
  }
}

/** Each CLI a session still waits for, with the earliest spawn time of them. */
function waitingHarnesses(deps: PendingLaunchDeps): Map<LaunchHarness, number> {
  const roots = new Map<LaunchHarness, number>();
  for (const session of deps.activeSessions.values()) {
    if (!isWaiting(session)) continue;
    const h = deps.getHarness(session.runtime);
    if (!h.matchesLaunch) continue;
    const at = session.pendingLaunch.spawnedAt;
    roots.set(h, Math.min(roots.get(h) ?? at, at));
  }
  return roots;
}

/** The transcripts of a CLI written since a launch of it, or a minute before. */
function freshTranscripts(deps: PendingLaunchDeps, h: LaunchHarness, since: number): string[] {
  const { PROJECTS_DIR, fs, path } = deps;
  const candidates: string[] = [];
  // Claude's folders live under the injected PROJECTS_DIR, not its own root.
  const dirs = h.folderPrefix ? h.listFolders().map((f) => h.folderPath(f.slice(present(h.folderPrefix, 'folder prefix').length))) : h.listFolders().map((f) => path.join(PROJECTS_DIR, f));
  for (const dir of dirs) {
    for (const filePath of h.listTranscripts(dir)) {
      try {
        if (fs.statSync(filePath).mtimeMs >= since - 60000) candidates.push(filePath);
      } catch {
        // Gone before it was looked at.
      }
    }
  }
  return candidates;
}

/**
 * The ids a database CLI's pending launches were started on: its candidates,
 * since its sessions have no file to turn up.
 */
function launchTags(get: GetDeps, h: { id: string }): string[] {
  const { activeSessions, DEFAULT_HARNESS } = get();
  const tags: string[] = [];
  for (const session of activeSessions.values()) {
    if (session.exited || session.realSessionId || !session.pendingLaunch?.tag) continue;
    if ((session.runtime || DEFAULT_HARNESS) === h.id) tags.push(session.pendingLaunch.tag);
  }
  return tags;
}

/**
 * Look through every folder a pending session could have landed in.
 *
 * Only the folders that changed since the launch are worth reading, which in
 * practice is today's date directory.
 */
function sweepLaunches(get: GetDeps): void {
  const deps = get();
  for (const [h, since] of waitingHarnesses(deps)) {
    if (h.watchPaths) resolveLaunches(get, launchTags(get, h), h.id);
    else resolveLaunches(get, freshTranscripts(deps, h, since));
  }
}

/** Is any session still waiting for its transcript to appear, or followed for the ones it may begin? */
function anyWaiting(get: GetDeps): boolean {
  const { activeSessions } = get();
  for (const session of activeSessions.values()) {
    if (isWaiting(session) || isFollowed(session)) return true;
  }
  return false;
}

export function createPendingLaunch(get: GetDeps) {
  return {
    resolvePendingLaunches: (candidatePaths: readonly string[], harnessId: string | null = null): void => resolveLaunches(get, candidatePaths, harnessId),
    sweepPendingLaunches: (): void => sweepLaunches(get),
    pendingLaunchTags: (h: { id: string }): string[] => launchTags(get, h),
    hasPendingLaunches: (): boolean => anyWaiting(get),
  };
}
