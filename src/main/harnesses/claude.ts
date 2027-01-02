// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Claude Code harness.
//
// Owns everything that is specific to how the `claude` CLI stores sessions on
// disk and how it is launched:
//
//   - transcript layout: ~/.claude/projects/<encoded-project>/<sessionId>.jsonl
//   - transcript format: one JSON object per line
//   - launch flags: --session-id / --resume / --fork-session / …
//
// Nothing outside this file should assume any of that. See harnesses/index.js
// for the shape every harness implements.

import { closeSync, existsSync, openSync, readSync, readdirSync, type Dirent } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { scanLines } from '../jsonl-scan';
import { claudeFolderPath } from '../claude-accounts';
import { encodeProjectPath } from '../encode-project-path';
import { parseTitleState, isOwnTitle, titleFromTerminal, classifyNotification, parseStatusReport, parseTaskReport, statusId, liveStatus } from './claude-signals';
import { buildLaunchArgs } from './claude-launch';
import { id, entryOf, readSessionFile } from './claude-session';
import type { Harness, PendingLaunch } from './types';
import type { LaunchSignals, TranscriptEntry } from './claude-transcript-types';

const label = 'Claude';
const binary = 'claude';

// Claude owns the unprefixed folder namespace: a key is the encoded project
// path exactly as it sits in ~/.claude/projects. Harnesses added later carry a
// prefix so their keys can never be mistaken for one of these — encodeProjectPath
// emits [a-zA-Z0-9-] only, so any key containing a '/' is unambiguously theirs.
const folderPrefix = null;

// A Claude folder IS a project: every transcript in it shares one cwd, so the
// project is derived once per folder rather than per file.
const groupsByProject = true;

// --- Layout ---

function sessionsRoot(): string {
  return join(homedir(), '.claude', 'projects');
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

/** Folder keys under sessionsRoot(). For Claude these are encoded project paths. */
function listFolders(): string[] {
  try {
    return readdirSync(sessionsRoot(), { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name !== '.git')
      .map((d) => d.name);
  } catch {
    return [];
  }
}

/** A key is a name under sessionsRoot(), or the whole path of another account's folder (claude-accounts.ts). */
function folderPath(folder: string): string {
  return claudeFolderPath(sessionsRoot(), folder);
}

/** Which folder a project's sessions live in. */
function folderForProject(projectPath: string): string | null {
  return encodeProjectPath(projectPath);
}

/** Transcript files inside a folder directory, as absolute paths. */
function listTranscripts(dir: string): string[] {
  try {
    return readdirSync(dir)
      .filter((f) => f.endsWith('.jsonl'))
      .map((f) => join(dir, f));
  } catch {
    return [];
  }
}

/**
 * Absolute transcript path for a cached row. `sessionFile` is authoritative
 * when present; rows written before that column existed reconstruct the path
 * from folder + sessionId, which is exactly how Claude names its files.
 */
/** Claude names each transcript after its session id. */
function sessionIdFromPath(filePath: string): string {
  return basename(filePath, '.jsonl');
}

function transcriptPath({ sessionId, folder, sessionFile }: { sessionId: string; folder: string; sessionFile?: string | null }): string {
  if (sessionFile) return sessionFile;
  return join(folderPath(folder), sessionId + '.jsonl');
}

// --- Project path derivation ---

function extractCwdFromJsonl(filePath: string): string | null {
  let cwd: string | null = null;
  const readCwd = (line: string): false | undefined => {
    try {
      const entry = JSON.parse(line) as TranscriptEntry;
      if (entry.cwd) {
        cwd = entry.cwd;
        return false;
      }
    } catch {
      // A line that is not JSON, a torn one, says no cwd: the next one is read.
    }
  };
  try {
    // A scan that stopped at a cwd leaves no tail.
    const { tail } = scanLines(filePath, 0, readCwd);
    if (tail) readCwd(tail);
  } catch {
    return null;
  }
  return cwd;
}

/** The transcript an entry of a session's folder holds: itself, or the first of its subagents. */
function transcriptUnder(subDir: string, entry: Dirent): string | undefined {
  if (entry.isFile() && entry.name.endsWith('.jsonl')) return join(subDir, entry.name);
  if (!entry.isDirectory() || entry.name !== 'subagents') return undefined;
  const agentFile = readdirSync(join(subDir, 'subagents')).find((f) => f.endsWith('.jsonl'));
  return agentFile ? join(subDir, 'subagents', agentFile) : undefined;
}

/** The cwd of a session subdirectory (a UUID folder with subagent .jsonl files). */
function cwdUnder(subDir: string): string | null {
  try {
    for (const entry of readdirSync(subDir, { withFileTypes: true })) {
      const jsonlPath = transcriptUnder(subDir, entry);
      const cwd = jsonlPath ? extractCwdFromJsonl(jsonlPath) : null;
      if (cwd) return cwd;
    }
  } catch {
    // A folder that cannot be listed says no cwd: the next one is tried.
  }
  return null;
}

/** The project a folder belongs to, read out of any transcript it contains. */
function deriveProjectPath(folderPath: string): string | null {
  try {
    const entries = readdirSync(folderPath, { withFileTypes: true });
    // Check direct .jsonl files first
    for (const e of entries) {
      if (e.isFile() && e.name.endsWith('.jsonl')) {
        const cwd = extractCwdFromJsonl(join(folderPath, e.name));
        if (cwd) return cwd;
      }
    }
    // Check session subdirectories
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      const cwd = cwdUnder(join(folderPath, e.name));
      if (cwd) return cwd;
    }
  } catch {
    // A folder that cannot be read belongs to no project that can be told.
  }
  return null;
}

// --- New-session detection ---
//
// A Claude session is told its id up front (--session-id), a fork too:
// `--resume <source> --fork-session --session-id <id>` makes the fork's
// transcript use exactly that id (claude 2.0.73 and later), so nothing has to
// be detected. readLaunchSignals and matchesLaunch below only serve forks that
// an older build started under a temporary id and herdr-core kept running.

/** No Claude launch needs its real id discovered: every one pre-assigns it. */
function needsIdDetection(): boolean {
  return false;
}

/**
 * The head of a transcript, null when it cannot be read.
 *
 * A bounded chunk rather than the file: a fork's first lines can include
 * file-history snapshots tens of kilobytes long, and this runs for every file
 * the watcher reports.
 */
function headOfTranscript(filePath: string): string | null {
  try {
    const fd = openSync(filePath, 'r');
    try {
      const buf = Buffer.alloc(524288);
      const bytes = readSync(fd, buf, 0, buf.length, 0);
      return buf.toString('utf8', 0, bytes);
    } finally {
      closeSync(fd);
    }
  } catch {
    return null;
  }
}

/** What the first lines of a transcript say of the fork it may be. */
type ForkSignals = Pick<LaunchSignals, 'forkedFrom' | 'cwd' | 'startedAt'>;

/** Keeps the first parent, cwd and time that the entries name. */
function takeSignals(entry: TranscriptEntry, found: ForkSignals): void {
  if (!found.forkedFrom && entry.forkedFrom?.sessionId) found.forkedFrom = entry.forkedFrom.sessionId;
  if (!found.cwd && entry.cwd) found.cwd = entry.cwd;
  if (!found.startedAt && entry.timestamp) found.startedAt = entry.timestamp;
}

/** The signals of a transcript's head, up to its first message. */
function signalsIn(head: string): ForkSignals {
  const found: ForkSignals = { forkedFrom: null, cwd: null, startedAt: null };
  for (const line of head.split('\n')) {
    if (!line) continue;
    const entry = entryOf(line);
    if (entry === undefined) continue; // a truncated tail line
    if (entry.type === 'file-history-snapshot') continue;
    takeSignals(entry, found);
    if (entry.type === 'user' || entry.type === 'assistant') break;
  }
  return found;
}

/** Read the head of a transcript for the signals that identify a fork. */
function readLaunchSignals(filePath: string): LaunchSignals | null {
  const head = headOfTranscript(filePath);
  if (head === null) return null;
  return {
    sessionId: sessionIdFromPath(filePath),
    originator: null, // Claude has no equivalent of codex's originator tag
    ...signalsIn(head),
    isSubagent: false, // subagent transcripts live in a subdirectory we never scan
  };
}

// A transcript written slightly before the spawn timestamp is still plausibly
// ours: the two clocks are not the same source.
const SPAWN_SKEW_MS = 5000;

/**
 * Does this transcript belong to the fork we just launched?
 *
 * Matched on the parent id it records, which is unambiguous — unlike a
 * heuristic on file mtime, several forks of one parent stay distinguishable by
 * the spawn time, and a pre-existing fork of the same parent is excluded.
 */
function matchesLaunch(signals: LaunchSignals | null, { forkFrom, spawnedAt }: PendingLaunch): boolean {
  if (!signals || !signals.sessionId || !forkFrom) return false;
  if (signals.forkedFrom !== forkFrom) return false;
  if (!signals.startedAt) return false;
  const started = Date.parse(signals.startedAt);
  return Number.isFinite(started) && started >= Number(spawnedAt) - SPAWN_SKEW_MS;
}

/**
 * Transcript records as the JSONL viewer wants them.
 *
 * Claude's own format IS the viewer's format — the viewer was written against
 * it — so this is identity. It exists so the viewer never has to know which
 * CLI wrote the file it is showing.
 */
function toViewerEntries(entries: unknown[]): unknown[] {
  return entries;
}

const harness = {
  id,
  label,
  binary,
  folderPrefix,
  groupsByProject,
  available,
  sessionsRoot,
  listFolders,
  folderPath,
  folderForProject,
  listTranscripts,
  sessionIdFromPath,
  transcriptPath,
  deriveProjectPath,
  readSessionFile,
  toViewerEntries,
  needsIdDetection,
  readLaunchSignals,
  matchesLaunch,
  parseTitleState,
  isOwnTitle,
  titleFromTerminal,
  classifyNotification,
  parseStatusReport,
  parseTaskReport,
  statusId,
  liveStatus,
  buildLaunchArgs,
};

// Checked against the interface without the excess-property check: each
// harness also exports helpers of its own.
Object.assign(module, { exports: harness satisfies Harness }); // module.exports itself would be untyped (`any`)
