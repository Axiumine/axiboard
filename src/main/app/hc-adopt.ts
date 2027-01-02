// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions herdr-core kept running while Axiboard was closed: each is
// rebuilt from its labels and attached again, and the ids of Claude's are
// claimed. Moved from main.js unchanged; main.js's state (hcEngine changes) is
// read through `get` when these run, so it may be declared after this is made.
// It also hands on locateHc, which finds the hc to run (hc-adopt-locate.ts).

import type * as FsModule from 'fs';
import { isShell } from '../../../shared/src/other-cli';
import { claudeFolderPath, otherAccountFolder } from '../claude-accounts';
import { labelledCli } from '../other-clis';
import { adoptOpencode, type KeptStateDeps } from './opencode-kept-state';
import { fieldOf, messageIn, present } from '../../common/unknown-values';

/** A record's labels, as herdr-core keeps them (hc-engine.js). */
type HcLabels = Record<string, string | undefined>;

/** One terminal herdr-core lists. */
interface HcRecord {
  address?: string;
  cwd?: string;
  created_ms?: number;
  labels?: HcLabels;
}

interface HcPty {
  relabel?(labels: Record<string, string>): void;
}

interface ClaimableSession {
  runtime?: string | null;
  pendingLaunch?: unknown;
}

interface KeptTools {
  launchId: string | null;
  tokenHash: string | null;
}

interface Log {
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
}

export interface HcAdoptDeps {
  // A Claude session's folder is a string by then (adoptHcSessions).
  path: { join(...parts: Array<string | null>): string };
  fs: Pick<typeof FsModule, 'readdirSync'>;
  process: { platform: string };
  PROJECTS_DIR: string;
  DEFAULT_HARNESS: string;
  readHead(file: string, bytes: number): string;
  /** The folder its label or herdr-core names; without either the record cannot be picked up. */
  encodeProjectPath(projectPath: string | undefined): string;
  getHarness(id: string): unknown;
  getMeta(sessionId: string): { projectId?: string | null; trackId?: string | null } | null | undefined;
  getCachedSession(sessionId: string): { folder?: string | null } | null | undefined;
  createTerminalActivity(options: { shellName: string; canPollProcess: boolean; pickedUp: boolean }): unknown;
  startTerminalActivitySweep(): void;
  activeSessions: Map<string, unknown>;
  claimSessionId(id: string): void;
  wireSessionPty(sessionId: string, session: object, harness: unknown): void;
  opencodeTools: KeptStateDeps['opencodeTools'];
  emit: KeptStateDeps['emit'];
  /** Its IDE server in the bridge, under the key its labels kept (mcp-bridge.ts); null without one. */
  adoptMcpServer(sessionId: string, key: string | undefined, port: number): { port: number; key: string } | null;
  /** Finds out its Claude account (claude-account-watch.ts). */
  accountWatch?: { watch(session: object): void };
  knowledge: { sessionLaunch(projectId: string | null, runtime: string): { opencodeServer?: unknown } };
  log: Log;
  hcEngine: {
    list(): Promise<HcRecord[]>;
    adopt(record: HcRecord, options: { history: number }): Promise<HcPty | null | undefined>;
    /** hc-ended.ts. */
    removeEnded?(): Promise<void>;
  } | null;
}

type GetDeps = () => HcAdoptDeps;

/** The .jsonl files of a Claude project folder, and the slug of one session, as open-terminal reads them. */
function claudeFolderSnapshot(get: GetDeps, projectFolder: string | null, sessionId: string): { known: Set<string>; slug: unknown } {
  const deps = get();
  const { path, fs, PROJECTS_DIR } = deps;
  const dir = projectFolder ? claudeFolderPath(PROJECTS_DIR, projectFolder) : PROJECTS_DIR;
  let known = new Set<string>();
  let slug: unknown = null;
  try {
    known = new Set(fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')));
  } catch {
    // No folder yet: nothing is known.
  }
  try {
    for (const line of deps
      .readHead(path.join(dir, sessionId + '.jsonl'), 8192)
      .split('\n')
      .filter(Boolean)) {
      const found = fieldOf(JSON.parse(line), 'slug');
      if (found) {
        slug = found;
        break;
      }
    }
  } catch {
    // No transcript, or a line cut by the read: no slug.
  }
  return { known, slug };
}

/**
 * Is an adopted Claude session's id a real one, not the temporary id a fork
 * runs under until its transcript is found? A fork's temporary id is never a
 * transcript's name or a cached session's: only an id the CLI wrote is.
 * Older builds left the labels of a fork that already had its id saying it
 * was still waiting.
 */
function adoptedIdIsReal(get: GetDeps, known: Set<string>, sessionId: string): boolean {
  const deps = get();
  if (known.has(sessionId + '.jsonl')) return true;
  try {
    return !!deps.getCachedSession(sessionId);
  } catch {
    return false;
  }
}

/**
 * Claim a Claude session's id as soon as it is known: when a new session or a
 * fork starts, and when one is picked up from herdr-core. Until the app closes,
 * its transcript is then never taken for another session's new id, even if this
 * session has exited or changed id before the transcript is first seen. The
 * transcript of a fork of a branched session names an older ancestor, which
 * may be running and would take it.
 * Not when a session is `resumed`. Its transcript is already there, and may be
 * one that a running session has just made (/branch, an accepted plan) and must
 * still change to once the resumed one has closed. An id claimed earlier stays
 * claimed. A session picked up from herdr-core is claimed even if it had been
 * resumed: its labels do not say so, and it may have no transcript yet. Most
 * are claimed before this (claimKeptClaudeIds); here it adds the ones whose
 * labels say they wait although their id is real.
 * Not for a fork from an older build that waits for its id: its key is a
 * temporary one. Never for Codex or OpenCode: resolvePendingLaunches gives a
 * new session of theirs its id, and refuses one that is already claimed (for
 * OpenCode, the very id it was started on). A plain terminal has no runtime.
 */
function claimKnownClaudeId(get: GetDeps, sessionId: string, session: ClaimableSession, { resumed = false }: { resumed?: boolean } = {}): void {
  const deps = get();
  if (resumed || session.runtime !== deps.DEFAULT_HARNESS || session.pendingLaunch) return;
  deps.claimSessionId(sessionId);
}

/**
 * Claim the known ids of the Claude sessions herdr-core kept running, before
 * the first is adopted. They are adopted one at a time while the project
 * folders are already watched, so one already adopted could take the
 * transcript of one still to come (see claimKnownClaudeId). Claude's sessions
 * are told apart as in adoptHcSessions. With pendingSpawnedAt the id may be
 * temporary: its own adoption decides. A claim stays if the adoption fails, as
 * the session may still be running.
 * Limit: if it has ended, an older build's fork waiting for that id can get it only at the next start.
 */
function claimKeptClaudeIds(get: GetDeps, records: readonly HcRecord[]): void {
  const deps = get();
  for (const record of records) {
    try {
      const { sid, kind, runtime, pendingSpawnedAt } = record.labels || {};
      const isClaude = kind !== 'terminal' && (runtime || deps.DEFAULT_HARNESS) === deps.DEFAULT_HARNESS;
      if (sid && isClaude && !pendingSpawnedAt) deps.claimSessionId(sid);
    } catch {
      // adoptHcSessions logs a record that cannot be read.
    }
  }
}

/**
 * The launch ids and the current ids in herdr-core's records, whether or not
 * their sessions can be picked up. Null without records, when one has no id
 * that can be read, or when its launch id cannot: that one names its file. A
 * session without a launch id has no file. An older build may have started it;
 * its `sid` counts.
 */
function recordedIds(records: readonly HcRecord[] | null | undefined): string[] | null {
  if (!records) return null;
  const ids: string[] = [];
  const isId = (id: unknown): id is string => typeof id === 'string' && id !== '';
  for (const record of records) {
    let sid: unknown;
    let launchId: unknown;
    try {
      ({ launchId } = present(record.labels, 'labels'));
    } catch {
      return null;
    }
    try {
      ({ sid } = present(record.labels, 'labels'));
    } catch {
      // The launch id is enough.
    }
    if (!isId(launchId ?? sid)) return null;
    ids.push(...[launchId, sid].filter(isId));
  }
  return ids;
}

const TOKEN_HASH = /^[0-9a-f]{64}$/;

/**
 * What endTools needs for a session herdr-core kept, from its own labels. Not
 * from its row: of several processes of one session, only the newest one's
 * token is there. Without a hash in the label, its exit clears no token.
 */
function keptTools({ launchId = null, tokenHash }: { launchId?: string | null; tokenHash?: unknown }): KeptTools {
  return { launchId, tokenHash: typeof tokenHash === 'string' && TOKEN_HASH.test(tokenHash) ? tokenHash : null };
}

/** The code graph's server for an OpenCode session of the project, when the app adds it (knowledge.js sessionLaunch), or null. */
function opencodeGraphFor(get: GetDeps, projectId: string | null): unknown {
  const { knowledge, log } = get();
  try {
    return knowledge.sessionLaunch(projectId, 'opencode').opencodeServer ?? null;
  } catch (err) {
    log.warn('[knowledge] session launch', messageIn(err));
    return null;
  }
}

type HcEngine = NonNullable<HcAdoptDeps['hcEngine']>;

/** One record being picked up: what adoptHcSessions read when it started, and the labels of the record. */
interface Kept {
  deps: HcAdoptDeps;
  hcEngine: HcEngine;
  record: HcRecord;
  labels: HcLabels;
  sessionId: string;
}

/** Where a Claude session's transcript is, what its folder holds, and whether the id it goes by is real. */
function transcriptFacts(get: GetDeps, { deps, labels, sessionId }: Kept, isClaude: boolean, projectPath: string | undefined) {
  if (!isClaude) return { projectFolder: null, known: new Set<string>(), slug: null, idIsReal: false };
  // Where its transcript is, when it has one: an account's own folder (claude-accounts.ts).
  const projectFolder = otherAccountFolder(deps.getCachedSession(sessionId)?.folder) || deps.encodeProjectPath(projectPath);
  const { known, slug } = claudeFolderSnapshot(get, projectFolder, sessionId);
  // Claude only: the others identify their launch by a tag that stays valid.
  const idIsReal = !!labels.pendingSpawnedAt && adoptedIdIsReal(get, known, sessionId);
  return { projectFolder, known, slug, idIsReal };
}

/** What a record's labels and folder say of the session it keeps. */
function factsOf(get: GetDeps, kept: Kept) {
  const { deps, record, labels } = kept;
  const isPlainTerminal = labels.kind === 'terminal';
  const otherCli = isPlainTerminal ? labelledCli(labels) : undefined;
  const runtimeId = isPlainTerminal ? null : labels.runtime || deps.DEFAULT_HARNESS;
  const harness = runtimeId ? deps.getHarness(runtimeId) : null;
  const projectPath = labels.projectPath || record.cwd;
  const transcript = transcriptFacts(get, kept, runtimeId === deps.DEFAULT_HARNESS, projectPath);
  return { isPlainTerminal, otherCli, runtimeId, harness, projectPath, ...transcript };
}

type Facts = ReturnType<typeof factsOf>;

/** What its labels say of where it belongs and how it was launched. */
function launchedAs(labels: HcLabels, { projectPath, idIsReal }: Facts) {
  return {
    forkFrom: labels.forkFrom || null,
    projectId: labels.projectId || null,
    trackId: labels.trackId || null,
    pendingLaunch:
      labels.pendingSpawnedAt && !idIsReal
        ? {
            tag: labels.pendingTag || null,
            forkFrom: labels.forkFrom || null,
            projectPath,
            spawnedAt: Number(labels.pendingSpawnedAt),
          }
        : null,
  };
}

/** The busy/idle reader of a shell; null for a CLI's session, and for a CLI the user added. */
function activityOf({ deps, labels }: Kept, facts: Facts): unknown {
  if (!isShell(facts)) return null;
  return deps.createTerminalActivity({
    shellName: labels.shell || 'zsh',
    canPollProcess: deps.process.platform !== 'win32',
    // A command may be running in it already (terminal-activity.ts).
    pickedUp: true,
  });
}

/** The session as the app keeps it, on the terminal attached again. */
function sessionFrom(kept: Kept, facts: Facts, pty: HcPty | null | undefined, ideServer: { port: number; key: string } | null) {
  const { record, labels } = kept;
  const { isPlainTerminal, otherCli, runtimeId, projectPath, projectFolder, known, slug } = facts;
  return {
    pty,
    rendererAttached: false,
    exited: false,
    outputBuffer: [],
    outputBufferSize: 0,
    altScreen: false,
    projectPath,
    firstResize: true,
    projectFolder,
    knownJsonlFiles: known,
    sessionSlug: slug,
    isPlainTerminal,
    ...(otherCli && { otherCli }),
    runtime: runtimeId,
    activity: activityOf(kept, facts),
    ...launchedAs(labels, facts),
    // The id its process was started on, and the tag of its conversations: absent from an older build's labels.
    ...(labels.launchedAs && { launchedAs: labels.launchedAs }),
    ...(labels.originTag && { originTag: labels.originTag }),
    // Its IDE server is the bridge's, which kept it while Axiboard was away
    // (ideKey). One started before the bridge went with the Axiboard that
    // started it, and Claude only reconnects to one that is back within
    // seconds: its diffs show in the terminal until it is resumed.
    mcpServer: ideServer,
    ideLost: labels.ide === '1' && !ideServer,
    tools: isPlainTerminal ? null : keptTools(labels),
    _openedAt: Number(labels.openedAt) || record.created_ms || Date.now(),
    adopted: true,
  };
}

type Session = ReturnType<typeof sessionFrom>;

/** A CLI's session without a project in its labels takes the one kept for it. */
function fileUnderProject({ deps, sessionId }: Kept, session: Session): void {
  if (session.isPlainTerminal || session.projectId) return;
  const meta = deps.getMeta(sessionId);
  if (meta?.projectId) {
    session.projectId = meta.projectId;
    session.trackId = meta.trackId || null;
  }
}

/** The labels said it was still waiting, but its id is real: say so at the next start too. */
function clearWaitingLabels({ deps, sessionId }: Kept, session: Session): void {
  try {
    session.pty?.relabel?.({ pendingTag: '', pendingSpawnedAt: '' });
  } catch (err) {
    deps.log.error(`[hc] could not clear the labels of ${sessionId}`, err);
  }
}

/** One record of herdr-core's: its session rebuilt, attached again and followed. */
async function pickUp(get: GetDeps, kept: Kept): Promise<void> {
  const { deps, hcEngine, record, labels, sessionId } = kept;
  const { activeSessions, log } = deps;
  const facts = factsOf(get, kept);
  const ideServer = labels.ide === '1' ? deps.adoptMcpServer(sessionId, labels.ideKey, Number(labels.idePort) || 0) : null;
  const session = sessionFrom(kept, facts, await hcEngine.adopt(record, { history: 1000 }), ideServer);
  fileUnderProject(kept, session);
  if (facts.idIsReal) clearWaitingLabels(kept, session);
  activeSessions.set(sessionId, session);
  claimKnownClaudeId(get, sessionId, session);
  if (session.activity) deps.startTerminalActivitySweep();
  deps.wireSessionPty(sessionId, session, facts.harness);
  deps.accountWatch?.watch(session);
  // Its tools come back on a new connection to OpenCode's service, and its code graph there (opencode-tools.js).
  if (facts.runtimeId === 'opencode') adoptOpencode(get(), { sessionId, session, labels }, opencodeGraphFor(get, session.projectId));
  log.info(`[hc] picked up ${sessionId} (${labels.kind || 'cli'}) running in ${record.address}`);
}

/**
 * The sessions herdr-core kept running while Axiboard was closed: each is
 * rebuilt from its labels and attached again, its screen and history first,
 * so the list shows it running and opening it shows where it is.
 */
async function adoptHcSessions(get: GetDeps): Promise<void> {
  const deps = get();
  const hcEngine = present(deps.hcEngine, 'herdr-core engine');
  // Those that ended while Axiboard was closed: list() does not name them.
  void hcEngine.removeEnded?.();
  const records = await hcEngine.list();
  claimKeptClaudeIds(get, records);
  for (const record of records) {
    let sessionId: string | undefined;
    try {
      const labels: HcLabels = record.labels || {};
      sessionId = labels.sid;
      if (!sessionId || deps.activeSessions.has(sessionId)) continue;
      await pickUp(get, { deps, hcEngine, record, labels, sessionId });
    } catch (err) {
      deps.log.error(`[hc] could not pick up ${sessionId || 'a session'}`, err);
    }
  }
}

export function createHcAdopt(get: GetDeps) {
  return {
    claudeFolderSnapshot: (projectFolder: string | null, sessionId: string) => claudeFolderSnapshot(get, projectFolder, sessionId),
    adoptedIdIsReal: (known: Set<string>, sessionId: string): boolean => adoptedIdIsReal(get, known, sessionId),
    claimKnownClaudeId: (sessionId: string, session: ClaimableSession, options?: { resumed?: boolean }): void => claimKnownClaudeId(get, sessionId, session, options),
    claimKeptClaudeIds: (records: readonly HcRecord[]): void => claimKeptClaudeIds(get, records),
    recordedIds,
    keptTools,
    opencodeGraphFor: (projectId: string | null): unknown => opencodeGraphFor(get, projectId),
    adoptHcSessions: (): Promise<void> => adoptHcSessions(get),
  };
}

// Finding hc.
export { locateHc } from './hc-adopt-locate';
/** @public The tests read these from here, by a path knip does not follow. */
export { parseVersion, versionAtLeast } from './hc-adopt-locate';
export type { HcLocation } from './hc-adopt-locate';
