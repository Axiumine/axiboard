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

import { closeSync, existsSync, fstatSync, openSync, readSync, readdirSync, type Dirent, type Stats } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { createHash } from 'node:crypto';
import { scanLines } from '../jsonl-scan';
import { claudeFolderPath } from '../claude-accounts';
import { encodeProjectPath } from '../encode-project-path';
import { emptyMessageWindows, pushMessageWindow, messageWindowColumns, parseMessageWindows } from '../message-windows';
import { parseTitleState, isOwnTitle, titleFromTerminal, classifyNotification, parseStatusReport, statusId, liveStatus } from './claude-signals';
import { buildLaunchArgs } from './claude-launch';
import { present } from '../../common/present';
import type { Harness, PendingLaunch, SessionRow } from './types';
import type { ContentBlock, LaunchSignals, ParseState, Reading, TranscriptEntry } from './claude-transcript-types';

const id = 'claude';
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
    } catch {}
  };
  try {
    const { tail } = scanLines(filePath, 0, readCwd);
    if (!cwd && tail) readCwd(tail);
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
  } catch {}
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
  } catch {}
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
 * Read the head of a transcript for the signals that identify a fork.
 *
 * Reads a bounded chunk rather than the file: a fork's first lines can include
 * file-history snapshots tens of kilobytes long, and this runs for every file
 * the watcher reports.
 */
function readLaunchSignals(filePath: string): LaunchSignals | null {
  let head: string;
  try {
    const fd = openSync(filePath, 'r');
    try {
      const buf = Buffer.alloc(524288);
      const bytes = readSync(fd, buf, 0, buf.length, 0);
      head = buf.toString('utf8', 0, bytes);
    } finally {
      closeSync(fd);
    }
  } catch {
    return null;
  }

  let forkedFrom: string | null = null;
  let cwd: string | null = null;
  let startedAt: string | null = null;
  for (const line of head.split('\n')) {
    if (!line) continue;
    let entry: TranscriptEntry;
    try {
      entry = JSON.parse(line) as TranscriptEntry;
    } catch {
      continue;
    } // a truncated tail line
    if (entry.type === 'file-history-snapshot') continue;
    if (!forkedFrom && entry.forkedFrom?.sessionId) forkedFrom = entry.forkedFrom.sessionId;
    if (!cwd && entry.cwd) cwd = entry.cwd;
    if (!startedAt && entry.timestamp) startedAt = entry.timestamp;
    if (entry.type === 'user' || entry.type === 'assistant') break;
  }

  return {
    sessionId: sessionIdFromPath(filePath),
    originator: null, // Claude has no equivalent of codex's originator tag
    forkedFrom,
    cwd,
    startedAt,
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

// --- Transcript parsing ---

const HEAD_BYTES = 4096; // guard window for append-only transcripts

function hashHead(fd: number, stat: Stats): string {
  const n = Math.min(HEAD_BYTES, stat.size);
  if (n === 0) return '';
  const buf = Buffer.allocUnsafe(n);
  if (readSync(fd, buf, 0, n, 0) !== n) throw new Error('JSONL head changed during read');
  // Version the state: v2 cached capped text and included non-conversation records.
  // Rebuild those rows only when their transcript next changes.
  // Include file identity so an atomic replacement with the same prefix resets.
  return (
    'v3:' +
    createHash('sha1') // nosemgrep: ajinabraham.njsscan.crypto.crypto_node.node_sha1 -- a short content fingerprint to tell versions apart, not a security use
      .update(`${stat.dev}:${stat.ino}:`)
      .update(buf)
      .digest('hex')
  );
}

/** Accumulator. Every field is either a first-occurrence or a running total,
 *  which is what makes resuming mid-file valid. */
function emptyState(): ParseState {
  return { summary: '', messageCount: 0, textParts: [], windows: emptyMessageWindows(), slug: null, customTitle: null, aiTitle: null, firstTimestamp: null, lastTimestamp: null, pullRequests: new Set() };
}

function stateFrom(prev: SessionRow): ParseState {
  return {
    ...emptyState(),
    summary: prev.summary || '',
    messageCount: prev.messageCount || 0,
    textParts: prev.textContent ? [prev.textContent] : [],
    windows: parseMessageWindows(prev),
    slug: prev.slug || null,
    customTitle: prev.customTitle || null,
    aiTitle: prev.aiTitle || null,
    firstTimestamp: prev.firstTimestamp || null,
    lastTimestamp: prev.lastTimestamp || null,
  };
}

function applyLine(line: string, st: ParseState): void {
  let entry: TranscriptEntry;
  try {
    entry = JSON.parse(line) as TranscriptEntry;
  } catch {
    return;
  }

  if (entry.timestamp) {
    if (!st.firstTimestamp || entry.timestamp < st.firstTimestamp) st.firstTimestamp = entry.timestamp;
    if (!st.lastTimestamp || entry.timestamp > st.lastTimestamp) st.lastTimestamp = entry.timestamp;
  }

  if (entry.slug && !st.slug) st.slug = entry.slug;
  if (entry.type === 'custom-title' && entry.customTitle) st.customTitle = entry.customTitle;
  if (entry.type === 'ai-title' && entry.aiTitle) st.aiTitle = entry.aiTitle;
  if (entry.type === 'pr-link' && entry.prUrl) st.pullRequests.add(entry.prUrl);

  const isConversationMessage = entry.type === 'user' || entry.type === 'assistant' || (entry.type === 'message' && (entry.role === 'user' || entry.role === 'assistant'));
  if (isConversationMessage) st.messageCount++;

  const msg = entry.message;
  const text =
    typeof msg === 'string'
      ? msg
      : typeof msg?.content === 'string'
        ? msg.content
        : Array.isArray(msg?.content)
          ? msg.content
              .filter((block): block is ContentBlock => block?.type === 'text' && typeof block.text === 'string')
              .map((block) => block.text)
              .join('\n')
          : '';

  if (!st.summary && (entry.type === 'user' || (entry.type === 'message' && entry.role === 'user'))) {
    // Skip local command messages (! prefix) — use the next real user message.
    // They start with one of these tags; a prompt may quote them anywhere else.
    if (text && !/^\s*<(bash-input|bash-stdout|local-command-caveat)>/.test(text)) {
      // Use scheduled task name if present
      const taskMatch = text.match(/<scheduled-task\s+name="([^"]+)"/);
      st.summary = taskMatch ? 'Scheduled: ' + present(taskMatch[1], 'the name of the scheduled task') : text.slice(0, 120);
    }
  }

  // Search every conversation text block without tools, thinking, or bookkeeping.
  if (isConversationMessage && text) {
    st.textParts.push(text);
    pushMessageWindow(st.windows, text);
  }
}

/** Whether a cached row is of this transcript, with the head it has now. */
function sameTranscript(prev: SessionRow, { sessionId, filePath, headHash }: Reading): boolean {
  return prev.runtime === id && prev.sessionId === sessionId && prev.sessionFile === filePath && prev.headHash === headHash;
}

/** Whether the file has more after what the row was read up to, or nothing changed. */
function readUpTo(prev: SessionRow, stat: Stats): boolean {
  const bytes = Number(prev.indexedBytes);
  // A row cached before the message windows existed is read once from the start.
  // fileMtime is the ISO string here (SessionRow types it as a number).
  return typeof prev.headTexts === 'string' && Number.isSafeInteger(prev.indexedBytes) && bytes > 0 && bytes <= stat.size && (bytes < stat.size || prev.fileMtime === stat.mtime.toISOString());
}

/** The cached row a read goes on from, or null to read the transcript from its start. */
function resumable(prev: SessionRow | null, reading: Reading): SessionRow | null {
  return prev && reading.headHash && sameTranscript(prev, reading) && readUpTo(prev, reading.stat) ? prev : null;
}

/** The session as it is cached, from what was accumulated. */
function rowOf(st: ParseState, { sessionId, folder, projectPath, filePath, stat, headHash }: Reading, scanned: { indexedBytes: number; bytesRead: number }) {
  const fileMtime = stat.mtime.toISOString();
  return {
    sessionId,
    folder,
    projectPath,
    runtime: id,
    sessionFile: filePath,
    summary: st.summary,
    firstPrompt: st.summary,
    created: st.firstTimestamp || stat.birthtime.toISOString(),
    modified: st.lastTimestamp || fileMtime,
    fileMtime, // an ISO string, see readUpTo
    messageCount: st.messageCount,
    textContent: st.textParts.join('\n'),
    ...messageWindowColumns(st.windows),
    slug: st.slug,
    customTitle: st.customTitle,
    aiTitle: st.aiTitle,
    pullRequests: [...st.pullRequests],
    firstTimestamp: st.firstTimestamp,
    lastTimestamp: st.lastTimestamp,
    headHash,
    ...scanned,
  };
}

/**
 * Parse metadata in bounded chunks. A cached row lets append-only transcripts
 * resume at the previous newline instead of re-reading their entire history.
 * Head changes, replacement, truncation, or a changed file with no growth reset
 * the accumulator. In-place edits beyond the head while also growing the file
 * are outside this append-only contract; a full re-index is needed for those.
 */
function readSessionFile(filePath: string, folder: string, projectPath: string | null, prev: SessionRow | null = null): SessionRow | null {
  const sessionId = basename(filePath, '.jsonl');
  let fd: number | null = null;
  try {
    fd = openSync(filePath, 'r');
    const stat = fstatSync(fd);
    const reading: Reading = { sessionId, filePath, folder, projectPath, stat, headHash: hashHead(fd, stat) };
    const cached = resumable(prev, reading);
    const st = cached ? stateFrom(cached) : emptyState();
    const start = cached ? Number(cached.indexedBytes) : 0;
    // Hash and scan the same descriptor and only the size captured above.
    // Concurrent appends are left for the next pass; read errors return null
    // rather than saving partial metadata under a supposedly up-to-date mtime.
    const { consumed, read, tail } = scanLines(fd, start, (line: string) => applyLine(line, st), stat.size);
    if (tail) applyLine(tail, st);
    const after = fstatSync(fd);
    if (after.size < stat.size || (after.size === stat.size && after.mtimeMs !== stat.mtimeMs)) return null;
    if (!st.summary || st.messageCount < 1) return null;
    // A complete JSON value without a newline is displayed but cannot be
    // accumulated safely: re-read it next time instead of double-counting it.
    return rowOf(st, reading, { indexedBytes: tail ? 0 : consumed, bytesRead: read + Math.min(HEAD_BYTES, stat.size) });
  } catch {
    return null;
  } finally {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {}
    }
  }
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
  statusId,
  liveStatus,
  buildLaunchArgs,
};

// Checked against the interface without the excess-property check: each
// harness also exports helpers of its own.
Object.assign(module, { exports: harness satisfies Harness }); // module.exports itself would be untyped (`any`)
