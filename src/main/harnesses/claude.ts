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

import { closeSync, existsSync, fstatSync, openSync, readSync, readdirSync, type Stats } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { createHash } from 'node:crypto';
import { scanLines } from '../jsonl-scan';
import { claudeFolderPath } from '../claude-accounts';
import { encodeProjectPath } from '../encode-project-path';
import { emptyMessageWindows, pushMessageWindow, messageWindowColumns, parseMessageWindows } from '../message-windows';
import type { Harness, LaunchArgsInput, PendingLaunch, SessionRow } from './types';

/** One block of a message's content array. */
interface ContentBlock {
  type?: string;
  text?: unknown;
}

/** One line of a Claude transcript, as far as this file reads it. */
interface TranscriptEntry {
  type?: string;
  role?: string;
  cwd?: string;
  timestamp?: string;
  slug?: string;
  customTitle?: string;
  aiTitle?: string;
  forkedFrom?: { sessionId?: string } | null;
  message?: string | { content?: string | (ContentBlock | null)[] } | null;
}

/** What readLaunchSignals reads out of the head of a transcript. */
interface LaunchSignals {
  sessionId: string;
  originator: null;
  forkedFrom: string | null;
  cwd: string | null;
  startedAt: string | null;
  isSubagent: boolean;
}

/** The metadata accumulated while a transcript is scanned. */
interface ParseState {
  summary: string;
  messageCount: number;
  textParts: string[];
  windows: { head: string[]; tail: string[] };
  slug: string | null;
  customTitle: string | null;
  aiTitle: string | null;
  firstTimestamp: string | null;
  lastTimestamp: string | null;
}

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
      .filter(d => d.isDirectory() && d.name !== '.git')
      .map(d => d.name);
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
      .filter(f => f.endsWith('.jsonl'))
      .map(f => join(dir, f));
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
      if (entry.cwd) { cwd = entry.cwd; return false; }
    } catch {}
  };
  try {
    const { tail } = scanLines(filePath, 0, readCwd);
    if (!cwd && tail) readCwd(tail);
  } catch { return null; }
  return cwd;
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
    // Check session subdirectories (UUID folders with subagent .jsonl files)
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      const subDir = join(folderPath, e.name);
      try {
        const subFiles = readdirSync(subDir, { withFileTypes: true });
        for (const sf of subFiles) {
          let jsonlPath: string | undefined;
          if (sf.isFile() && sf.name.endsWith('.jsonl')) {
            jsonlPath = join(subDir, sf.name);
          } else if (sf.isDirectory() && sf.name === 'subagents') {
            const agentFiles = readdirSync(join(subDir, 'subagents')).filter(f => f.endsWith('.jsonl'));
            if (agentFiles.length > 0) jsonlPath = join(subDir, 'subagents', agentFiles[0]);
          }
          if (jsonlPath) {
            const cwd = extractCwdFromJsonl(jsonlPath);
            if (cwd) return cwd;
          }
        }
      } catch {}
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
  } catch { return null; }

  let forkedFrom: string | null = null;
  let cwd: string | null = null;
  let startedAt: string | null = null;
  for (const line of head.split('\n')) {
    if (!line) continue;
    let entry: TranscriptEntry;
    try { entry = JSON.parse(line) as TranscriptEntry; } catch { continue; } // a truncated tail line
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
  return Number.isFinite(started) && started >= (spawnedAt as number) - SPAWN_SKEW_MS;
}

// --- Transcript parsing ---

const HEAD_BYTES = 4096;          // guard window for append-only transcripts

function hashHead(fd: number, stat: Stats): string {
  const n = Math.min(HEAD_BYTES, stat.size);
  if (n === 0) return '';
  const buf = Buffer.allocUnsafe(n);
  if (readSync(fd, buf, 0, n, 0) !== n) throw new Error('JSONL head changed during read');
  // Version the state: v2 cached capped text and included non-conversation records.
  // Rebuild those rows only when their transcript next changes.
  // Include file identity so an atomic replacement with the same prefix resets.
  return 'v3:' + createHash('sha1') // nosemgrep: ajinabraham.njsscan.crypto.crypto_node.node_sha1 -- a short content fingerprint to tell versions apart, not a security use
    .update(`${stat.dev}:${stat.ino}:`).update(buf).digest('hex');
}

/** Accumulator. Every field is either a first-occurrence or a running total,
 *  which is what makes resuming mid-file valid. */
function emptyState(): ParseState {
  return { summary: '', messageCount: 0, textParts: [], windows: emptyMessageWindows(), slug: null, customTitle: null, aiTitle: null, firstTimestamp: null, lastTimestamp: null };
}

function stateFrom(prev: SessionRow): ParseState {
  return {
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
  try { entry = JSON.parse(line) as TranscriptEntry; } catch { return; }

  if (entry.timestamp) {
    if (!st.firstTimestamp || entry.timestamp < st.firstTimestamp) st.firstTimestamp = entry.timestamp;
    if (!st.lastTimestamp || entry.timestamp > st.lastTimestamp) st.lastTimestamp = entry.timestamp;
  }

  if (entry.slug && !st.slug) st.slug = entry.slug;
  if (entry.type === 'custom-title' && entry.customTitle) st.customTitle = entry.customTitle;
  if (entry.type === 'ai-title' && entry.aiTitle) st.aiTitle = entry.aiTitle;

  const isConversationMessage = entry.type === 'user' || entry.type === 'assistant' ||
    (entry.type === 'message' && (entry.role === 'user' || entry.role === 'assistant'));
  if (isConversationMessage) {
    st.messageCount++;
  }

  const msg = entry.message;
  const text = typeof msg === 'string' ? msg :
    (typeof msg?.content === 'string' ? msg.content :
    (Array.isArray(msg?.content) ? msg.content
      .filter((block): block is ContentBlock => block?.type === 'text' && typeof block.text === 'string')
      .map(block => block.text).join('\n') : ''));

  if (!st.summary && (entry.type === 'user' || (entry.type === 'message' && entry.role === 'user'))) {
    // Skip local command messages (! prefix) — use the next real user message.
    // They start with one of these tags; a prompt may quote them anywhere else.
    if (text && !/^\s*<(bash-input|bash-stdout|local-command-caveat)>/.test(text)) {
      // Use scheduled task name if present
      const taskMatch = text.match(/<scheduled-task\s+name="([^"]+)"/);
      st.summary = taskMatch ? 'Scheduled: ' + taskMatch[1] : text.slice(0, 120);
    }
  }

  // Search every conversation text block without tools, thinking, or bookkeeping.
  if (isConversationMessage && text) {
    st.textParts.push(text);
    pushMessageWindow(st.windows, text);
  }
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
    const fileMtime = stat.mtime.toISOString();
    const headHash = hashHead(fd, stat);
    const canResume = !!prev && !!headHash
      && prev.runtime === id && prev.sessionId === sessionId
      && prev.sessionFile === filePath && prev.headHash === headHash
      // A row cached before the message windows existed is read once from the start.
      && typeof prev.headTexts === 'string'
      && Number.isSafeInteger(prev.indexedBytes) && (prev.indexedBytes as number) > 0
      && (prev.indexedBytes as number) <= stat.size
      // fileMtime is the ISO string here (SessionRow types it as a number).
      && ((prev.indexedBytes as number) < stat.size || (prev.fileMtime as unknown) === fileMtime);
    const st = canResume ? stateFrom(prev as SessionRow) : emptyState();
    const start = canResume ? (prev as SessionRow).indexedBytes as number : 0;
    // Hash and scan the same descriptor and only the size captured above.
    // Concurrent appends are left for the next pass; read errors return null
    // rather than saving partial metadata under a supposedly up-to-date mtime.
    const { consumed, read, tail } = scanLines(fd, start, (line: string) => applyLine(line, st), stat.size);
    if (tail) applyLine(tail, st);
    const after = fstatSync(fd);
    if (after.size < stat.size || (after.size === stat.size && after.mtimeMs !== stat.mtimeMs)) return null;
    if (!st.summary || st.messageCount < 1) return null;
    return {
      sessionId, folder, projectPath, runtime: id, sessionFile: filePath,
      summary: st.summary, firstPrompt: st.summary,
      created: st.firstTimestamp || stat.birthtime.toISOString(),
      modified: st.lastTimestamp || fileMtime,
      fileMtime: fileMtime as unknown as number, // an ISO string, see canResume
      messageCount: st.messageCount, textContent: st.textParts.join('\n'),
      ...messageWindowColumns(st.windows),
      slug: st.slug, customTitle: st.customTitle, aiTitle: st.aiTitle,
      firstTimestamp: st.firstTimestamp, lastTimestamp: st.lastTimestamp,
      headHash,
      // A complete JSON value without a newline is displayed but cannot be
      // accumulated safely: re-read it next time instead of double-counting it.
      indexedBytes: tail ? 0 : consumed,
      bytesRead: read + Math.min(HEAD_BYTES, stat.size),
    };
  } catch {
    return null;
  } finally {
    if (fd !== null) { try { closeSync(fd); } catch {} }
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

// --- Activity signalling ---

// Claude marks a working session by prefixing its terminal title with a spinner
// frame, and an idle one with U+2733. Versions through 2.1.227 used braille;
// 2.1.228+ use the four rotating half-circle glyphs U+25D0-U+25D3.
const SPINNER_MIN = 0x2800, SPINNER_MAX = 0x28FF;
const HALF_CIRCLE_MIN = 0x25D0, HALF_CIRCLE_MAX = 0x25D3;
const IDLE_MARK = '\u2733'; // ✳

/** What an OSC 0 title says about the session: 'busy', 'idle', or nothing. */
function parseTitleState(title: unknown): 'busy' | 'idle' | null {
  const first = String(title || '').charAt(0);
  if (!first) return null;
  const code = first.charCodeAt(0);
  if ((code >= SPINNER_MIN && code <= SPINNER_MAX) ||
      (code >= HALF_CIRCLE_MIN && code <= HALF_CIRCLE_MAX)) return 'busy';
  if (first === IDLE_MARK) return 'idle';
  return null;
}

/**
 * The session's title in a terminal title: Claude puts its topic for the
 * session after the status mark ("✳ Fix the login form"). null while it is
 * still the program's name.
 */
function titleFromTerminal(title: unknown): string | null {
  const text = String(title || '');
  const rest = (parseTitleState(text) ? text.slice(1) : text).trim();
  if (!rest || /^claude( code)?$/i.test(rest)) return null;
  return rest;
}

/**
 * What an OSC 9 notification means.
 *
 * 'attention' — the session is blocked on the user
 * 'idle'      — the turn finished and a response is waiting to be read
 */
function classifyNotification(message: unknown): string | null {
  const text = String(message || '');
  // "Claude Code needs your attention", "…needs your approval for the plan",
  // "Claude needs your permission to use {tool}", "…wants to enter plan mode"
  if (/attention|approval|permission|needs your|wants to enter/i.test(text)) return 'attention';
  // "Claude is waiting for your input" — a delayed idle notification
  if (/waiting for your input/i.test(text)) return 'idle';
  return null;
}

// --- Launch ---

// The levels `claude --effort` accepts. Checked rather than passed blind: a
// stored setting can outlive the claude version that understood it, and an
// unknown level fails the launch.
const EFFORT_LEVELS = new Set(['low', 'medium', 'high', 'xhigh', 'max']);

/**
 * Argv for the claude binary. Returned as an array so the caller can quote it
 * for the target shell rather than building a command string here.
 */
function buildLaunchArgs({ sessionId, isNew, options, settings }: LaunchArgsInput): string[] {
  const args: string[] = [];
  // These options accept multiple values. Keep them before the required
  // session selector so it ends their lists before the positional prompt.
  // Otherwise project attachments can consume a schedule's entire prompt
  // as one more --add-dir value, leaving an empty interactive session.
  // --worktree is with them because its name is optional: without one, it
  // could take the prompt as its name.
  if (options?.allowedTools) args.push('--allowedTools', String(options.allowedTools));
  // An MCP server for this session only (the project's code graph, when the
  // agent has none of its own: knowledge.js sessionLaunch).
  if (options?.mcpConfig) args.push('--mcp-config', String(options.mcpConfig));
  if (options?.addDirs) {
    const dirs = String(options.addDirs).split(',').map(d => d.trim()).filter(Boolean);
    for (const dir of dirs) args.push('--add-dir', dir);
  }
  // The app's own hooks for a session that another one started (main.js,
  // launched-settings.js), along with the user's settings.
  if (settings) args.push('--settings', JSON.stringify(settings));
  // --worktree only applies when STARTING a session — it creates a fresh
  // isolated git worktree. Resuming (isNew === false) must reuse the
  // session's existing directory, so ignore the worktree option on resume
  // regardless of which call site supplied it (sidebar click, schedule
  // creator, fork, …). Otherwise a resume tries to spin up a new worktree
  // and fails to attach.
  if (isNew && options?.worktree) {
    args.push('--worktree');
    if (options.worktreeName) {
      args.push(String(options.worktreeName));
    }
  }
  if (options?.forkFrom) {
    // The fork gets the id chosen for it, so its map key is its real id from the start.
    args.push('--resume', String(options.forkFrom), '--fork-session', '--session-id', String(sessionId));
  } else if (isNew) {
    args.push('--session-id', String(sessionId));
  } else {
    args.push('--resume', String(sessionId));
  }

  if (options) {
    if (options.dangerouslySkipPermissions) {
      args.push('--dangerously-skip-permissions');
    } else if (options.permissionMode) {
      args.push('--permission-mode', String(options.permissionMode));
    }
    // Empty leaves the choice to claude's own default.
    if (options.model) {
      args.push('--model', String(options.model));
    }
    if (EFFORT_LEVELS.has(options.effort as string)) {
      args.push('--effort', options.effort as string);
    }
    if (options.chrome) {
      args.push('--chrome');
    }
  }

  if (options?.appendSystemPrompt) {
    args.push('--append-system-prompt', String(options.appendSystemPrompt));
  }

  // A first prompt, as the positional argument. Only for a brand-new session:
  // a resume continues where it was, and a fork carries its parent's prompt.
  if (isNew && !options?.forkFrom && options?.initialPrompt) {
    args.push(String(options.initialPrompt));
  }

  return args;
}

const harness = {
  id, label, binary, folderPrefix, groupsByProject,
  available, sessionsRoot, listFolders, folderPath, folderForProject,
  listTranscripts, sessionIdFromPath, transcriptPath,
  deriveProjectPath,
  readSessionFile, toViewerEntries,
  needsIdDetection, readLaunchSignals, matchesLaunch,
  parseTitleState, titleFromTerminal, classifyNotification,
  buildLaunchArgs,
};

// Checked against the interface without the excess-property check: each
// harness also exports helpers of its own.
module.exports = harness satisfies Harness;
