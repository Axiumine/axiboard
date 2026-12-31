// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import path from 'path';
import fs from 'fs';

/**
 * Fork / plan-accept detection for active PTY sessions.
 * Call init(ctx) once with shared context.
 */
import { agentLaunches } from './agents/agent-launch';
import { emit } from './broadcast';
import { claudeFolderPath } from './claude-accounts';
import { holdsRow, isPlanAccept, isSilent, isStale, matchesFork, readClearSignals, readNewSessionSignals } from './session-transitions-signals';
import type { NewSessionSignals } from './session-transitions-signals';

/** What this module reads and changes of an active session. */
export interface TransitionSession {
  exited?: boolean;
  isPlainTerminal?: boolean;
  knownJsonlFiles?: Set<string>;
  projectFolder?: string;
  forkFrom?: string | null;
  pendingLaunch?: unknown;
  realSessionId?: string | null;
  /** The id its process was started on (open-terminal.ts). */
  launchedAs?: string;
  sessionSlug?: string;
  pty?: { relabel?: (labels: { sid: string; pendingTag: string; pendingSpawnedAt: string }) => void } | null;
}

interface TransitionLog {
  info: (...args: unknown[]) => void;
  debug: (...args: unknown[]) => void;
  error?: (...args: unknown[]) => void;
}

export interface SessionTransitionsContext {
  PROJECTS_DIR: string;
  activeSessions: Map<string, TransitionSession>;
  log: TransitionLog;
  rekeyMcpServer: (oldId: string, newId: string) => void;
  copySessionAssignment?: ((fromId: string, toId: string) => unknown) | null;
  rekeySessionLaunch?: ((fromId: string, toId: string) => unknown) | null;
}

let PROJECTS_DIR: string;
let activeSessions: Map<string, TransitionSession>;
let log: TransitionLog;
let rekeyMcpServer: (oldId: string, newId: string) => void;
let copySessionAssignment: ((fromId: string, toId: string) => unknown) | null;
let rekeySessionLaunch: ((fromId: string, toId: string) => unknown) | null;
// The ids claimed for a session, for as long as the app runs: a Claude
// session's when it starts fresh (not when it is resumed) or is picked up from
// herdr-core, and any id given to a session later. A transcript whose id is
// claimed goes to no other session, even if its own has exited or changed id.
let claimedIds = new Set<string>();

export function init(ctx: SessionTransitionsContext): void {
  PROJECTS_DIR = ctx.PROJECTS_DIR;
  activeSessions = ctx.activeSessions;
  log = ctx.log;
  rekeyMcpServer = ctx.rekeyMcpServer;
  // A fork inherits its parent's project and track (db.js). Optional so the
  // tests that exercise detection alone need not provide it.
  copySessionAssignment = ctx.copySessionAssignment || null;
  // Who launched the session, its squad and its token belong to the launch,
  // not to the session a fork starts from (db.js). Optional for the same reason.
  rekeySessionLaunch = ctx.rekeySessionLaunch || null;
  claimedIds = new Set<string>();
}

/**
 * Remember that an id is a session's: claimed from its start or when it is
 * picked up (main.js, claimKnownClaudeId), or given to it here or by
 * resolvePendingLaunches.
 */
export function claimSessionId(id: string): void {
  claimedIds.add(id);
}

export function isSessionIdClaimed(id: string): boolean {
  return claimedIds.has(id);
}

// --- Fork / plan-accept detection ---

/**
 * Waiting for its id: launched as a fork under a temporary id, and no
 * transcript has been given to it yet. Since a fork is started with the id
 * chosen for it (harnesses/claude.js) only a fork that an older build started
 * and herdr-core kept running is ever waiting; every other session's map key is
 * already its real id. A session that was given its id has its pendingLaunch
 * cleared (here and in resolvePendingLaunches), and so do its herdr-core labels.
 */
function isWaitingForId(session: TransitionSession): boolean {
  return !session.exited && !!session.pendingLaunch && !session.realSessionId;
}

/**
 * Is this transcript already some other session's? Another live session has
 * the id as its key or as the real id it adopted, or the id was claimed for a
 * session this run (which may have exited or changed id since). Then it is not
 * a new id for the session being checked: a live source whose fork was claimed would
 * otherwise take the fork's id, and its launch data with it.
 */
function belongsToAnotherSession(session: TransitionSession, id: string): boolean {
  if (claimedIds.has(id)) return true;
  for (const [key, other] of activeSessions) {
    if (other === session || other.exited) continue;
    if (key === id || other.realSessionId === id) return true;
  }
  return false;
}

/**
 * Is a fork of this session waiting for its id? Then a new transcript naming
 * this session as its source may be that fork's, and the session leaves it for
 * a later look: the fork may take another transcript, or exit.
 */
function aForkOfIsWaiting(session: TransitionSession, sessionId: string): boolean {
  for (const other of activeSessions.values()) {
    if (other !== session && isWaitingForId(other) && other.forkFrom === sessionId) return true;
  }
  return false;
}

/** What is looked at in one pass over a project folder. */
interface FolderScan {
  folder: string;
  folderPath: string;
  currentFiles: string[];
}

/** A new transcript and what its first rows say. */
interface NewTranscript {
  newId: string;
  filePath: string;
  signals: NewSessionSignals;
}

/** What is made of a new transcript: the session's, one to look at again, or nothing of its own. */
type Verdict = 'matched' | 'recheck' | 'passed';

/**
 * The transcripts a session knows of, when it may change id in this folder; null when it may not. A fork that may not
 * is said why.
 */
function knownFiles(sessionId: string, session: TransitionSession, folder: string): Set<string> | null {
  const live = !session.exited && !session.isPlainTerminal;
  if (live && session.knownJsonlFiles && session.projectFolder === folder) return session.knownJsonlFiles;
  if (live && session.forkFrom) {
    const mismatch = `folderMismatch(${String(session.projectFolder)} vs ${folder})`;
    log.info(`[fork-detect] skipped session=${sessionId} forkFrom=${session.forkFrom} reason=${session.knownJsonlFiles ? mismatch : 'noKnown'}`);
  }
  return null;
}

/** A transcript with no signal yet: still being written, stale, or a fork's file that is matched at once. */
function judgeSilent(sessionId: string, session: TransitionSession, { newId, filePath, signals }: NewTranscript): 'judge' | 'recheck' | 'passed' {
  // Fork file with only snapshots (no user turn yet) — a fork waiting for its id (older build) matches it immediately
  if (signals.hasSnapshots && session.forkFrom && isWaitingForId(session)) {
    log.info(`[detect] session=${sessionId} matching snapshot-only fork file=${newId}`);
    // It goes on to the matching, which finds it by what a fork's file looks like
    return 'judge';
  }
  if (!isStale(filePath)) return 'recheck';
  log.info(`[detect] session=${sessionId} archiving stale empty file=${newId}`);
  return 'passed';
}

function logChecking(sessionId: string, session: TransitionSession, { newId, signals }: NewTranscript): void {
  const seen = JSON.stringify({ forkedFrom: signals.forkedFrom || null, parentSessionId: signals.parentSessionId || null, slug: signals.slug || null });
  if (session.forkFrom) {
    log.info(`[detect] session=${sessionId} checking newFile=${newId} signals=${seen} forkFrom=${session.forkFrom}`);
  } else {
    log.debug(`[detect] session=${sessionId} checking newFile=${newId} signals=${seen} forkFrom=none`);
  }
}

/**
 * Only a fork that an older build started under a temporary id (and herdr-core kept running) waits for its id. It
 * finds it through the source it was forked from; a session whose id is known never does. Such a fork whose transcript
 * names an older ancestor (forked from a branched session) is not found: that case is left as it is.
 */
function isOfWaitingFork(session: TransitionSession, { newId, signals }: NewTranscript): boolean {
  return isWaitingForId(session) && !!session.forkFrom && matchesFork(signals, session.forkFrom, newId);
}

function logNoMatch(sessionId: string, forkFrom: string, { newId, signals }: NewTranscript): void {
  log.info(`[detect] session=${sessionId} NO MATCH for newFile=${newId} forkFrom=${forkFrom} parentSessionId=${signals.parentSessionId || 'null'} forkedFrom=${signals.forkedFrom || 'null'}`);
}

/**
 * A conversation begun by /clear is the one of the process whose launch id its rows carry. They do so from the first
 * turn on: until then it is looked at again. null for a transcript that no /clear began, which a copy of one that did
 * is too: a /branch names its source, and a --fork-session has the row of the /clear of a conversation already there.
 */
function judgeClear(sessionId: string, session: TransitionSession, { newId, filePath }: NewTranscript, folderPath: string): Verdict | null {
  const { cleared, launchId, commandUuid, copied } = readClearSignals(filePath);
  if (!cleared || copied) return null;
  if (launchId === null) return 'recheck';
  if (launchId !== (session.launchedAs ?? sessionId)) return 'passed';
  const earlier = [...new Set(session.knownJsonlFiles)].map((file) => path.join(folderPath, file)).filter((file) => file !== filePath);
  if (commandUuid !== null && holdsRow(earlier, commandUuid)) return null;
  log.info(`[detect] session=${sessionId} was cleared into ${newId}`);
  return 'matched';
}

function judge(sessionId: string, session: TransitionSession, found: NewTranscript, folderPath: string): Verdict {
  // File exists but has no parseable content yet — skip and retry next cycle
  // But if the file's mtime is older than 1 hour, treat it as stale and archive it
  if (isSilent(found.signals)) {
    const silent = judgeSilent(sessionId, session, found);
    if (silent !== 'judge') return silent;
  }
  logChecking(sessionId, session, found);
  const { newId, filePath, signals } = found;
  // A session forking inside its own CLI: the new transcript names it as its source.
  const ownFork = signals.forkedFrom === sessionId;
  const forked = ownFork || isOfWaitingFork(session, found);
  if (session.forkFrom && !forked) logNoMatch(sessionId, session.forkFrom, found);
  // A fork of this session is still waiting for its transcript and may own
  // this one. Look again next time (as for an empty file).
  if (ownFork && aForkOfIsWaiting(session, sessionId)) {
    log.info(`[detect] session=${sessionId} leaves newFile=${newId} to a fork that is still waiting`);
    return 'recheck';
  }
  if (forked) return 'matched';
  return isPlanAccept(signals, path.join(folderPath, sessionId + '.jsonl'), filePath) ? 'matched' : 'passed';
}

/** The filing and the launch data go with the session to its new id. */
function carryOver(sessionId: string, newId: string, forkFrom: string | null | undefined, wasTemporary: boolean): void {
  // The agent follows: a fork that waited for its id leaves it, any other old conversation keeps it.
  if (wasTemporary) agentLaunches.moved(sessionId, newId);
  else agentLaunches.inherited(sessionId, newId);
  if (copySessionAssignment) {
    // The launch id carries the filing when the session was started from
    // a project; otherwise a fork inherits the filing of its source.
    try {
      const copied = copySessionAssignment(sessionId, newId);
      if (!copied && forkFrom) copySessionAssignment(forkFrom, newId);
    } catch (err) {
      log.error?.('[session-transition] assignment copy failed', err);
    }
  }
  if (rekeySessionLaunch) {
    try {
      rekeySessionLaunch(sessionId, newId);
    } catch (err) {
      log.error?.('[session-transition] launch move failed', err);
    }
  }
}

/** The session goes on under the id of the new transcript. */
function adopt(sessionId: string, session: TransitionSession, { newId, signals }: NewTranscript, currentFiles: string[]): void {
  log.info(`[session-transition] ${sessionId} → ${newId} (${signals.forkedFrom || session.forkFrom ? 'fork' : 'plan-accept or clear'})`);
  const wasTemporary = !!session.pendingLaunch;
  session.knownJsonlFiles = new Set(currentFiles);
  session.realSessionId = newId;
  session.pendingLaunch = null;
  claimSessionId(newId);
  // Update slug from new session
  if (signals.slug) session.sessionSlug = signals.slug;
  activeSessions.delete(sessionId);
  activeSessions.set(newId, session);
  // In herdr-core the labels say which session this is on the next start.
  session.pty?.relabel?.({ sid: newId, pendingTag: '', pendingSpawnedAt: '' });
  // Re-key MCP server to match new session ID
  rekeyMcpServer(sessionId, newId);
  carryOver(sessionId, newId, session.forkFrom, wasTemporary);
  emit('session-forked', sessionId, newId);
}

/** Looks at the new transcripts until one is the session's. Returns those with nothing to tell yet. */
function followNewFiles(sessionId: string, session: TransitionSession, newFiles: string[], scan: FolderScan): Set<string> {
  const emptyFiles = new Set<string>(); // files with no signals yet (still being written)
  for (const newFile of newFiles) {
    const newId = path.basename(newFile, '.jsonl');
    // The session's own transcript (a fork's, from the id it was started with)
    // is never a change of id. Nor is another session's: live, or claimed for
    // a session earlier in this run. Either way nothing is left to do, so it
    // counts as known.
    if (newId === sessionId || belongsToAnotherSession(session, newId)) continue;
    const filePath = path.join(scan.folderPath, newFile);
    const found = { newId, filePath, signals: readNewSessionSignals(filePath) };
    const verdict = judgeClear(sessionId, session, found, scan.folderPath) ?? judge(sessionId, session, found, scan.folderPath);
    if (verdict === 'recheck') emptyFiles.add(newFile);
    if (verdict !== 'matched') continue;
    adopt(sessionId, session, found, scan.currentFiles);
    break; // Only one transition per session per flush
  }
  return emptyFiles;
}

/** Detect fork or plan-accept transitions for active PTY sessions in a folder */
export function detectSessionTransitions(folder: string): void {
  const folderPath = claudeFolderPath(PROJECTS_DIR, folder);
  let currentFiles: string[];
  try {
    currentFiles = fs.readdirSync(folderPath).filter((f) => f.endsWith('.jsonl'));
  } catch {
    return;
  }
  const scan: FolderScan = { folder, folderPath, currentFiles };

  for (const [sessionId, session] of [...activeSessions]) {
    // One whose id the launch matcher adopted keeps its launch key: left alone.
    // One that changed id here is keyed by the new one, and may change again.
    if (session.realSessionId && session.realSessionId !== sessionId) continue;
    const known = knownFiles(sessionId, session, folder);
    if (!known) continue;
    const newFiles = currentFiles.filter((f) => !known.has(f));
    if (newFiles.length === 0) continue;
    log.debug(`[detect] session=${sessionId} forkFrom=${session.forkFrom || 'none'} folder=${folder} newFiles=${newFiles.length} knownCount=${known.size} currentCount=${currentFiles.length}`);

    const emptyFiles = followNewFiles(sessionId, session, newFiles, scan);
    // Update known files, but exclude empty ones so they get rechecked next cycle
    const updated = new Set(currentFiles);
    for (const f of emptyFiles) updated.delete(f);
    session.knownJsonlFiles = updated;
  }
}
