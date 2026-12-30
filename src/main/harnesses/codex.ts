// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// OpenAI Codex harness.
//
// Codex stores sessions very differently from Claude, and most of this file
// exists to absorb those differences:
//
//   - transcripts live at $CODEX_HOME/sessions/YYYY/MM/DD/rollout-<ts>-<id>.jsonl,
//     so a folder is a DATE, not a project, and one folder holds sessions from
//     many projects. Each transcript carries its own cwd, hence groupsByProject.
//   - the file name is not the session id, hence sessionFile in session_cache.
//   - the transcript is only written on the first turn, so a launched-but-unused
//     session leaves nothing on disk at all.

import { closeSync, existsSync, openSync, readFileSync, readSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { buildLaunchArgs } from './codex-launch';
import { isSubagentMeta, ROLLOUT_RE, sessionIdFromPath } from './codex-rollout';
import type { RolloutEntry } from './codex-rollout';
import { readSessionFile } from './codex-session';
import { titlesAt } from './codex-titles';
import { toViewerEntries } from './codex-viewer';
import type { Harness, PendingLaunch, SessionRow } from './types';
import { fieldsIn, isList, isObject } from '../../common/unknown-values';

// --- Shapes of what codex writes and what this file returns (local, not exported) ---

/** What the first line of a rollout says about the launch that wrote it. */
interface LaunchSignals {
  sessionId: string | null;
  originator: string | null;
  forkedFrom: string | null;
  cwd: string | null;
  startedAt: string | null;
  isSubagent: boolean;
}

/** One model of $CODEX_HOME/models_cache.json, as far as this file reads it. */
interface CodexCacheModel {
  slug?: unknown;
  display_name?: unknown;
  supported_reasoning_levels?: unknown;
  default_reasoning_level?: unknown;
  visibility?: unknown;
}
const isCacheModel = (value: unknown): value is CodexCacheModel => isObject(value);
const isRolloutEntry = (value: unknown): value is RolloutEntry => isObject(value);

interface ModelCatalogEntry {
  slug: string;
  label: string;
  efforts: string[];
  defaultEffort: string | null;
  visible: boolean;
}

type CodexTitleState = 'busy' | 'attention' | 'idle';

const id = 'codex';
const label = 'Codex';
const binary = 'codex';

// Folder keys are date paths ('2026/08/26') under this prefix. encodeProjectPath
// emits [a-zA-Z0-9-] only, so a key containing '/' can never be a Claude one.
const folderPrefix = 'codex/';

// A codex folder is a date, so its sessions belong to different projects and the
// project has to be read per transcript. Claude's folder IS the project.
const groupsByProject = false;

// --- Layout ---

function codexHome(): string {
  return process.env.CODEX_HOME ? resolve(process.env.CODEX_HOME) : join(homedir(), '.codex');
}

function sessionsRoot(): string {
  return join(codexHome(), 'sessions');
}

/**
 * Codex keeps thread names outside the rollout transcript. Both its automatic
 * title and a later `/rename` are appended here as { id, thread_name,
 * updated_at } records, with the newest record for an id winning.
 */
function titleIndexPath(): string {
  return join(codexHome(), 'session_index.jsonl');
}

/** The thread names of the title index; null when it cannot be read (the titles already cached stay). */
function readSessionTitles(): Map<string, string | null> | null {
  return titlesAt(titleIndexPath());
}

/**
 * Is there anything to index here?
 *
 * Deliberately NOT a check for the binary on PATH: the packaged app inherits a
 * minimal environment from the Dock, while sessions are launched through a
 * login shell that sources the user's profile — so the main process's PATH is
 * not the PATH a session actually runs under, and probing it reported every CLI
 * as missing. Whether a CLI can be started is left to the launch itself, which
 * surfaces the shell's own error.
 */
function available(): boolean {
  return existsSync(sessionsRoot());
}

function subdirs(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);
  } catch {
    return [];
  }
}

/**
 * Every YYYY/MM/DD folder, as the prefixed keys stored in session_cache.folder.
 *
 * Old date folders never change, so the caller's mtime gate skips them for the
 * cost of one stat each — which is what keeps this cheap as history piles up.
 */
function listFolders(): string[] {
  const root = sessionsRoot();
  const folders: string[] = [];
  for (const y of subdirs(root)) {
    if (!/^\d{4}$/.test(y)) continue;
    for (const m of subdirs(join(root, y))) {
      if (!/^\d{2}$/.test(m)) continue;
      for (const d of subdirs(join(root, y, m))) {
        if (!/^\d{2}$/.test(d)) continue;
        // Always '/' — this is a stored key, not a filesystem path.
        folders.push(`${folderPrefix}${y}/${m}/${d}`);
      }
    }
  }
  return folders;
}

/** Takes the key with folderPrefix already stripped, e.g. '2026/08/26'. */
function folderPath(folder: string): string {
  return join(sessionsRoot(), ...folder.split('/'));
}

/** Codex has no per-project directory, so a project cannot be created here. */
function folderForProject(): null {
  return null;
}

/** A codex folder spans projects, so there is no folder-level project path. */
function deriveProjectPath(): null {
  return null;
}

function listTranscripts(dir: string): string[] {
  try {
    return readdirSync(dir)
      .filter((f) => ROLLOUT_RE.test(f))
      .map((f) => join(dir, f));
  } catch {
    return [];
  }
}

function transcriptPath({ sessionFile }: Partial<SessionRow>): string | null {
  // Unlike Claude, a codex path cannot be rebuilt from the session id: the file
  // name carries a timestamp and sits in a date directory. sessionFile is the
  // only way back to it, and is written for every codex row.
  return sessionFile || null;
}

// --- New-session detection ---
//
// codex will not accept a pre-assigned session id, and writes no transcript at
// all until the first turn. So a new session is launched under a temporary id
// and matched to its rollout afterwards.
//
// The handshake is CODEX_INTERNAL_ORIGINATOR_OVERRIDE, which codex copies
// verbatim into session_meta.originator. That gives an exact match even when
// several codex sessions start in the same directory at once.

/**
 * codex never accepts a pre-assigned id, so every new session — fresh or
 * forked — has to be matched to its transcript afterwards.
 */
function needsIdDetection({ isNew }: PendingLaunch): boolean {
  return !!isNew;
}

/**
 * Env tag identifying a session we launched.
 *
 * Restricted to [a-z0-9_]: the value ends up in an HTTP header, and the binary
 * carries an "ignoring invalid thread originator header value" path. The
 * hyphens of a uuid are stripped rather than risk it.
 */
function originatorTag(tempId: unknown): string {
  return 'axiboard_' + String(tempId).replace(/[^a-zA-Z0-9]/g, '');
}

function launchEnv(tempId: unknown): { CODEX_INTERNAL_ORIGINATOR_OVERRIDE: string } {
  return { CODEX_INTERNAL_ORIGINATOR_OVERRIDE: originatorTag(tempId) };
}

/** The head of a rollout, null when it cannot be read. */
function headOfRollout(filePath: string): string | null {
  try {
    const fd = openSync(filePath, 'r');
    try {
      const buf = Buffer.alloc(65536);
      const bytes = readSync(fd, buf, 0, buf.length, 0);
      return buf.toString('utf8', 0, bytes);
    } finally {
      closeSync(fd);
    }
  } catch {
    return null;
  }
}

/** The session_meta record a rollout starts with; null when line 1 is not one, or is still being written. */
function sessionMetaOf(head: string): RolloutEntry | null {
  const newline = head.indexOf('\n');
  if (newline === -1) return null;
  let entry: unknown;
  try {
    entry = JSON.parse(head.slice(0, newline));
  } catch {
    return null;
  }
  return isRolloutEntry(entry) && entry.type === 'session_meta' ? entry : null;
}

/**
 * Read just enough of a rollout's first line to decide whether it is ours.
 *
 * Cheap on purpose — this runs for every file the watcher reports, including
 * appends to large transcripts.
 */
function readLaunchSignals(filePath: string): LaunchSignals | null {
  const head = headOfRollout(filePath);
  const entry = head === null ? null : sessionMetaOf(head);
  if (!entry) return null;

  const payload = entry.payload || {};
  return {
    sessionId: sessionIdFromPath(filePath),
    originator: payload.originator || null,
    // Set when this rollout is a fork, naming the thread it came from.
    forkedFrom: payload.forked_from_id || null,
    cwd: payload.cwd || null,
    startedAt: payload.timestamp || entry.timestamp || null,
    isSubagent: isSubagentMeta(payload),
  };
}

// A rollout created slightly before the spawn timestamp is still plausibly ours:
// clocks and the two timestamps involved are not the same source.
const SPAWN_SKEW_MS = 5000;

/** Was this rollout written after we spawned, allowing for clock skew? */
function startedAfterSpawn(signals: LaunchSignals, spawnedAt: number): boolean {
  if (!signals.startedAt) return false;
  const started = Date.parse(signals.startedAt);
  return Number.isFinite(started) && started >= spawnedAt - SPAWN_SKEW_MS;
}

/**
 * Does this rollout belong to a session we just launched?
 *
 * A fork is matched by forked_from_id, NOT by the originator: `codex fork`
 * copies the originator from the thread it forks, so a fork we started carries
 * the tag of whichever launch created its parent. Matching on the tag there
 * either fails or, worse, claims the wrong session.
 *
 * For a fresh session the originator tag is exact and needs no other evidence.
 * The cwd fallback exists because the override is an internal variable that may
 * stop working. It refuses a rollout tagged for a DIFFERENT axiboard launch,
 * which is the one case two concurrent new sessions could steal each other's
 * transcript — a fork is exempt because its inherited tag says nothing about
 * which launch wrote it.
 */
function matchesLaunch(signals: LaunchSignals | null, { tag, forkFrom, projectPath, spawnedAt }: PendingLaunch): boolean {
  if (!signals || signals.isSubagent || !signals.sessionId) return false;

  if (forkFrom) {
    return signals.forkedFrom === forkFrom && startedAfterSpawn(signals, Number(spawnedAt));
  }

  if (tag && signals.originator === tag) return true;
  return untaggedIn(signals, projectPath) && startedAfterSpawn(signals, Number(spawnedAt));
}

/** Whether a rollout is of the project's folder and no axiboard launch tagged it. */
function untaggedIn(signals: LaunchSignals, projectPath: string | null | undefined): boolean {
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- an anchored prefix, with nothing repeated
  if (signals.originator && /^axiboard_/.test(signals.originator)) return false;
  return !!projectPath && signals.cwd === projectPath;
}

// --- Activity signalling ---

// codex builds its terminal title from a configurable list of items
// ([tui].terminal_title). The one that matters is `activity`, documented in the
// binary as "Spinner while working, action-required message while blocked" — a
// braille spinner frame while a turn runs, and "[ ! ] Action Required" or
// "[ . ] Action Required" while it is waiting on the user.
//
// The launch pins that list (see buildLaunchArgs) so the format is ours rather
// than whatever the user configured. Even so, this scans the whole title
// instead of just its first character: the item order is configurable, and a
// title that is merely in an unexpected shape must not silently read as idle
// and leave a blocked session looking finished.
const SPINNER_MIN = 0x2800,
  SPINNER_MAX = 0x28ff;
const ACTION_REQUIRED_RE = /action required/i;

function hasSpinnerFrame(text: string): boolean {
  for (const ch of text) {
    const code = Number(ch.codePointAt(0));
    if (code >= SPINNER_MIN && code <= SPINNER_MAX) return true;
  }
  return false;
}

/**
 * What an OSC 0 title says about the session.
 *
 * 'busy' | 'attention' | 'idle' | null. Unlike Claude there is no idle glyph —
 * an idle title is just the project name — so anything that is neither working
 * nor blocked is idle.
 */
function parseTitleState(title: unknown): CodexTitleState | null {
  const text = String(title);
  if (!title || !text) return null;
  if (ACTION_REQUIRED_RE.test(text)) return 'attention';
  if (hasSpinnerFrame(text)) return 'busy';
  return 'idle';
}

/**
 * What an OSC 9 notification means.
 *
 * codex sends exactly two kinds: "Approval requested: <command>" when it is
 * blocked on the user, and the agent's final message when a turn completes.
 */
function classifyNotification(message: unknown): 'attention' | 'idle' | null {
  const text = String(message).trim();
  if (!message || !text) return null;
  if (/^approval requested\b/i.test(text)) return 'attention';
  return 'idle';
}

// --- Launch ---

/** The efforts a model says it supports: a name each, or an object that holds one. */
function effortsOf(levels: unknown): string[] {
  return (isList(levels) ? levels : []).map((l) => (typeof l === 'string' ? l : fieldsIn(l).effort)).filter((e): e is string => typeof e === 'string' && !!e);
}

/** One model of the cache as the settings form reads it; null for one with no slug. */
function catalogEntryOf(m: unknown): ModelCatalogEntry | null {
  if (!isCacheModel(m) || typeof m.slug !== 'string' || !m.slug) return null;
  return {
    slug: m.slug,
    label: typeof m.display_name === 'string' && m.display_name ? m.display_name : m.slug,
    efforts: effortsOf(m.supported_reasoning_levels),
    defaultEffort: typeof m.default_reasoning_level === 'string' ? m.default_reasoning_level : null,
    visible: m.visibility !== 'hide',
  };
}

/**
 * Codex's model list, from the cache its own model picker reads
 * ($CODEX_HOME/models_cache.json). Each model names the reasoning efforts it
 * supports, which the settings form uses to keep an effort the model rejects
 * out of a launch. Read rather than running `codex debug models`: the main
 * process does not have the login shell's PATH (see available()). Empty when
 * codex has never fetched it or the file is not the shape expected.
 */
function readModelCatalog(): ModelCatalogEntry[] {
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(join(codexHome(), 'models_cache.json'), 'utf8'));
  } catch {
    return [];
  }
  const { models } = fieldsIn(data);
  return (isList(models) ? models : []).map(catalogEntryOf).filter((entry) => entry !== null);
}

const harness = {
  id,
  label,
  binary,
  folderPrefix,
  groupsByProject,
  titleIndexPath,
  readSessionTitles,
  parseTitleState,
  classifyNotification,
  buildLaunchArgs,
  launchEnv,
  originatorTag,
  readLaunchSignals,
  matchesLaunch,
  needsIdDetection,
  readModelCatalog,
  available,
  codexHome,
  sessionsRoot,
  listFolders,
  folderPath,
  folderForProject,
  listTranscripts,
  sessionIdFromPath,
  transcriptPath,
  isSubagentMeta,
  deriveProjectPath,
  readSessionFile,
  toViewerEntries,
};

// Checked against the interface without the excess-property check: each
// harness also exports helpers of its own.
Object.assign(module, { exports: harness satisfies Harness }); // module.exports itself would be untyped (`any`)
