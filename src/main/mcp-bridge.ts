// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/**
 * mcp-bridge.js — the IDE of Claude sessions, in Axiboard.
 *
 * Each Claude CLI gets an IDE server, so it sends openDiff / openFile /
 * closeAllDiffTabs / getDiagnostics calls to Axiboard's file panel instead of
 * a VS Code extension. The servers are the IDE bridge's (ide-bridge-server.ts,
 * a process of its own), so a session that herdr-core keeps running stays
 * connected while Axiboard restarts. This module answers the calls the bridge
 * passes on: it shows the diffs and the files, and gives back the answers.
 *
 * A server is known by a key of its own, which herdr-core keeps in the
 * session's labels (ideKey): the session's id may change, the key does not.
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { emit } from './broadcast';
import { createIdeBridgeClient } from './ide-bridge-client';
import { messageOf } from '../common/unknown-values';
import { readDocumentForIde, readForIde } from './ide-file';
import { keepLineEnds } from './text-line-ends';
import type { BridgeServerInfo } from './ide-bridge-protocol';

const IDE_DIR = path.join(os.homedir(), '.claude', 'ide');

/** The first port the IDE servers try (Settings › IDE Port). */
export const DEFAULT_IDE_BASE_PORT = 49746;

/** The logger the callers pass in (console-like). */
interface McpLog {
  debug: (message: string) => void;
  info: (message: string) => void;
  warn: (message: string) => void;
  error: (message: string, err?: unknown) => void;
}

/** What the user answered to a diff. */
interface DiffResult {
  action: string;
  content?: string | null | undefined;
}

/** The data a diff is shown with. */
interface DiffData {
  oldFilePath: string | undefined;
  oldContent: string;
  newContent: string | undefined;
  tabName: string | undefined;
}

interface PendingDiff {
  resolve: (result: DiffResult) => void;
  callId: number;
  tabName: string | undefined;
  data: DiffData;
  openedAt: number;
}

/** A session's server, as Axiboard knows it. */
interface ServerEntry {
  sessionId: string;
  key: string;
  port: number;
  pendingDiffs: Map<string, PendingDiff>;
}

/** The arguments of a tool call; every tool reads the keys it knows. */
interface ToolArgs {
  old_file_path?: string;
  new_file_contents?: string;
  tab_name?: string;
  filePath?: string;
  preview?: boolean;
  startText?: string;
  endText?: string;
}

/** What startMcpServer returns, and closeMcpServer takes back. */
export interface McpServerInfo {
  port: number;
  key: string;
}

export interface IdeBridgeSetup {
  dataDir: string;
  version: string;
  /** Start the bridge process (main.ts: ELECTRON_RUN_AS_NODE, detached). */
  spawnBridge: () => void;
  log: McpLog;
  /** The first port a new server tries (Settings › IDE Port). */
  basePort: () => number;
  platform?: string;
}

interface QueuedCall {
  callId: number;
  name: string;
  args: Record<string, unknown>;
}

// Set by initIdeBridge: every use of the log is after it (startMcpServer and the bridge's callbacks need the client it makes).
let log!: McpLog;
let basePort: () => number = () => DEFAULT_IDE_BASE_PORT;
let client: ReturnType<typeof createIdeBridgeClient> | null = null;

// key → ServerEntry
const servers = new Map<string, ServerEntry>();
// sessionId → its entry. When a session starts again before its old process
// has exited, its id leads to the newest server.
const bySession = new Map<string, ServerEntry>();
// Calls for a server no session has claimed yet: at a start, the bridge passes
// the diffs that wait before the kept sessions are picked up (adoptMcpServer).
const unclaimed = new Map<string, QueuedCall[]>();

function ensureIdeDir(): void {
  fs.mkdirSync(IDE_DIR, { recursive: true });
}

// ── The bridge ───────────────────────────────────────────────────────

/** Connect to the IDE bridge of this data folder, starting one if none runs. Once, at the app's start. */
export function initIdeBridge(setup: IdeBridgeSetup): Promise<boolean> {
  log = setup.log;
  basePort = setup.basePort;
  client = createIdeBridgeClient({
    dataDir: setup.dataDir,
    version: setup.version,
    spawnBridge: setup.spawnBridge,
    platform: setup.platform,
    log: { info: (m) => log.info(m), error: (m, err) => log.error(m, err) },
    onCall,
    onCli: (key, connected) => {
      const entry = servers.get(key);
      if (entry) log.debug(`[mcp] session=${entry.sessionId} CLI ${connected ? 'connected' : 'disconnected'}`);
    },
  });
  return client.startIfNeeded();
}

/**
 * Connected to the bridge now, or after the attempt in progress.
 * @public The tests wait for the bridge with it through require(), which Knip does not follow.
 */
export function ideBridgeReady(): Promise<boolean> {
  return client ? client.ready() : Promise.resolve(false);
}

function onCall(key: string, callId: number, name: string, args: Record<string, unknown>): void {
  const entry = servers.get(key);
  if (!entry) {
    const queue = unclaimed.get(key) ?? [];
    if (queue.length < 100) queue.push({ callId, name, args });
    unclaimed.set(key, queue);
    return;
  }
  void handleToolCall(entry, callId, name, args);
}

function sendResult(entry: ServerEntry, callId: number, result: unknown): void {
  client?.reply(entry.key, callId, { result });
}

function sendError(entry: ServerEntry, callId: number, code: number, message: string): void {
  client?.reply(entry.key, callId, { error: { code, message } });
}

// ── Tool Call Dispatch ───────────────────────────────────────────────

async function handleToolCall(entry: ServerEntry, callId: number, toolName: string, args: ToolArgs): Promise<void> {
  switch (toolName) {
    case 'openDiff':
      return handleOpenDiff(entry, callId, args);
    case 'openFile':
      return handleOpenFile(entry, callId, args);
    case 'close_tab':
      handleCloseTab(entry, callId, args);
      return;
    case 'closeAllDiffTabs':
      handleCloseAllDiffTabs(entry, callId);
      return;
    case 'getDiagnostics':
      handleGetDiagnostics(entry, callId);
      return;
    default:
      sendError(entry, callId, -32602, `Unknown tool: ${toolName}`);
  }
}

/** Whether a diff for this call is already shown: the bridge passes one that waits again when it reconnects, and it is shown once. */
function isShown(entry: ServerEntry, callId: number): boolean {
  return [...entry.pendingDiffs.values()].some((pending) => pending.callId === callId);
}

async function handleOpenDiff(entry: ServerEntry, callId: number, args: ToolArgs): Promise<void> {
  if (isShown(entry, callId)) return;

  const { old_file_path, new_file_contents, tab_name } = args;

  // Read the current file from disk
  const oldContent = await readForIde(
    old_file_path,
    () => log.debug(`[mcp] Could not read ${old_file_path} — treating as new file`),
    (message) => sendError(entry, callId, -32602, message),
  );
  // The same call may have come again while the file was read, or the session may have ended: nobody could answer its diff.
  if (oldContent === null || isShown(entry, callId) || servers.get(entry.key) !== entry) return;

  const diffId = crypto.randomUUID();
  const data = {
    oldFilePath: old_file_path,
    oldContent,
    newContent: new_file_contents,
    tabName: tab_name,
  };

  // Create a promise that will be resolved when the user acts on the diff
  const diffPromise = new Promise<DiffResult>((resolve) => {
    entry.pendingDiffs.set(diffId, { resolve, callId, tabName: tab_name, data, openedAt: Date.now() });
  });

  // Send to renderer
  emit('mcp-open-diff', entry.sessionId, diffId, data);

  // Await user action
  const result = await diffPromise;

  // Send JSON-RPC response back to Claude CLI
  sendResult(entry, callId, diffAnswer(result));
}

/** What the CLI reads of the user's answer to a diff. */
function diffAnswer(result: DiffResult) {
  if (result.action === 'accept-edited') {
    // User accepted with edits — return FILE_SAVED + new content
    return {
      content: [
        { type: 'text', text: 'FILE_SAVED' },
        { type: 'text', text: result.content },
      ],
    };
  }
  // User closed tab (accept as-is), or rejected
  return { content: [{ type: 'text', text: result.action === 'accept' ? 'TAB_CLOSED' : 'DIFF_REJECTED' }] };
}

async function handleOpenFile(entry: ServerEntry, callId: number, args: ToolArgs): Promise<void> {
  const { filePath, preview, startText, endText } = args;

  // A document is not text: it is read as its preview takes it, and shown by its editor.
  const document = filePath === undefined ? null : readDocumentForIde(filePath);
  if (document) {
    emit('mcp-open-file', entry.sessionId, document);
    sendResult(entry, callId, { content: [{ type: 'text', text: 'ok' }] });
    return;
  }

  const content = await readForIde(
    filePath,
    (err) => log.debug(`[mcp] Could not read ${filePath}: ${messageOf(err)}`),
    (message) => sendError(entry, callId, -32602, message),
  );
  if (content === null) return;

  emit('mcp-open-file', entry.sessionId, {
    filePath,
    content,
    preview: preview ?? false,
    startText: startText || '',
    endText: endText || '',
  });

  sendResult(entry, callId, {
    content: [{ type: 'text', text: 'ok' }],
  });
}

function handleCloseTab(entry: ServerEntry, callId: number, args: ToolArgs): void {
  const { tab_name } = args;
  log.debug(`[mcp] session=${entry.sessionId} close_tab: ${tab_name}`);

  // Find the pending diff by tab_name
  for (const [diffId, pending] of entry.pendingDiffs) {
    if (pending.tabName === tab_name) {
      entry.pendingDiffs.delete(diffId);
      pending.resolve({ action: 'accept' });

      // Notify renderer to close the tab
      emit('mcp-close-tab', entry.sessionId, diffId);
      break;
    }
  }

  sendResult(entry, callId, {
    content: [{ type: 'text', text: 'ok' }],
  });
}

function handleCloseAllDiffTabs(entry: ServerEntry, callId: number): void {
  log.debug(`[mcp] session=${entry.sessionId} closeAllDiffTabs`);

  // Resolve all pending diffs as TAB_CLOSED
  for (const [, pending] of entry.pendingDiffs) {
    pending.resolve({ action: 'accept' });
  }
  entry.pendingDiffs.clear();

  emit('mcp-close-all-diffs', entry.sessionId);

  sendResult(entry, callId, {
    content: [{ type: 'text', text: 'ok' }],
  });
}

function handleGetDiagnostics(entry: ServerEntry, callId: number): void {
  sendResult(entry, callId, {
    content: [{ type: 'text', text: '[]' }],
  });
}

// ── Public API ───────────────────────────────────────────────────────

function register(entry: ServerEntry): void {
  servers.set(entry.key, entry);
  bySession.set(entry.sessionId, entry);
  const queued = unclaimed.get(entry.key);
  unclaimed.delete(entry.key);
  for (const call of queued ?? []) void handleToolCall(entry, call.callId, call.name, call.args);
}

/** Forget a server here; the bridge keeps it or closes it, as the caller says. */
function forget(entry: ServerEntry): void {
  if (servers.get(entry.key) !== entry) return;
  servers.delete(entry.key);
  if (bySession.get(entry.sessionId) === entry) {
    bySession.delete(entry.sessionId);
    // A launch that found its session open closes the server it had started:
    // the session's own has the id again.
    const previous = [...servers.values()].findLast((other) => other.sessionId === entry.sessionId);
    if (previous) bySession.set(previous.sessionId, previous);
  }
  entry.pendingDiffs.clear();
}

/**
 * Start an IDE server for a session (in the bridge), on the first free port
 * from the base one of the settings. Resolves its port and its key.
 */
export async function startMcpServer(sessionId: string, workspaceFolders: string[], callerLog: McpLog = log): Promise<McpServerInfo> {
  if (!client) throw new Error('The IDE bridge is not set up');
  ensureIdeDir();
  const key = crypto.randomUUID();
  const port = await client.open(key, workspaceFolders, basePort());
  register({ sessionId, key, port, pendingDiffs: new Map() });
  callerLog.info(`[mcp] session=${sessionId} server started on port ${port}`);
  return { port, key };
}

/**
 * A session picked up from herdr-core: its server is the bridge's, under the
 * key its labels kept. Null without a key (it started before the bridge).
 */
export function adoptMcpServer(sessionId: string, key: string | undefined | null, port?: number | null): McpServerInfo | null {
  if (!key) return null;
  const existing = servers.get(key);
  if (existing) return { port: existing.port, key };
  const entry: ServerEntry = { sessionId, key, port: Number(port) || 0, pendingDiffs: new Map() };
  register(entry);
  return { port: entry.port, key };
}

/**
 * Once the kept sessions are picked up: close the bridge's servers of
 * sessions that ended while Axiboard was away.
 */
export async function reconcileMcpServers(): Promise<void> {
  if (!client || !client.mayHaveServers() || !(await client.ready())) return;
  const known: BridgeServerInfo[] = client.servers();
  for (const server of known) {
    const entry = servers.get(server.key);
    if (entry) {
      entry.port = server.port;
      continue;
    }
    unclaimed.delete(server.key);
    client.close(server.key);
    log.info(`[mcp] closed the IDE server on port ${server.port}: its session has ended`);
  }
}

/**
 * Shut down the MCP server for a session.
 * @public The tests close a session's server by its id with it through require(), which Knip does not follow.
 */
export function shutdownMcpServer(sessionId: string): void {
  const entry = bySession.get(sessionId);
  if (entry) closeMcpServer(entry);
}

/**
 * Close one server, as startMcpServer returned it, and no other: its session's
 * id may be another session's by now. Nothing happens if it is already closed.
 */
export function closeMcpServer(server: McpServerInfo | null | undefined): void {
  const entry = server?.key ? servers.get(server.key) : undefined;
  if (!entry) return;
  // The bridge answers its CLI's diffs that wait.
  for (const [, pending] of entry.pendingDiffs) pending.resolve({ action: 'accept' });
  forget(entry);
  client?.close(entry.key);
}

/**
 * Let go of a server and keep it in the bridge: its session may still run in
 * herdr-core, which lost track of it, and the next start picks it up again.
 */
export function detachMcpServer(server: McpServerInfo | null | undefined): void {
  const entry = server?.key ? servers.get(server.key) : undefined;
  if (entry) forget(entry);
}

/**
 * The app quits: the servers of the sessions that go on running (`keep`)
 * stay in the bridge, the others close. Then the bridge is let go.
 */
export function shutdownAll({ keep }: { keep?: (sessionId: string) => boolean } = {}): void {
  for (const entry of [...servers.values()]) {
    if (keep?.(entry.sessionId)) forget(entry);
    else closeMcpServer(entry);
  }
  client?.disconnect();
}

/**
 * Resolve a pending diff from the renderer or a paired phone. The first
 * answer wins; every client hears that the diff was answered.
 * @param {string} sessionId - the session the diff belongs to
 * @param {string} diffId - the pending diff
 * @param {string} action - 'accept' | 'accept-edited' | 'reject'
 * @param {string|null} editedContent - modified content (for accept-edited)
 * @returns {boolean} whether this answer was the one taken
 */
export function resolvePendingDiff(sessionId: string, diffId: string, action: string, editedContent?: string | null): boolean {
  const entry = bySession.get(sessionId);
  if (!entry) return false;

  const pending = entry.pendingDiffs.get(diffId);
  if (!pending) return false;

  entry.pendingDiffs.delete(diffId);
  // What an editor hands back keeps the line ends of the change as proposed: a phone's editor has LF alone to give.
  const proposed = pending.data.newContent;
  const content = typeof editedContent === 'string' && proposed !== undefined ? keepLineEnds(proposed, editedContent) : editedContent;
  pending.resolve({ action, content });
  emit('mcp-diff-resolved', sessionId, diffId, action);
  return true;
}

/** Every diff still waiting for an answer, for a client that connects after it opened. */
export function listPendingDiffs(): Array<DiffData & { sessionId: string; diffId: string; openedAt: number }> {
  const diffs: Array<DiffData & { sessionId: string; diffId: string; openedAt: number }> = [];
  for (const entry of bySession.values()) {
    for (const [diffId, pending] of entry.pendingDiffs) {
      diffs.push({ sessionId: entry.sessionId, diffId, ...pending.data, openedAt: pending.openedAt });
    }
  }
  return diffs;
}

/**
 * Re-key a server entry when session ID changes (e.g. fork).
 */
export function rekeyMcpServer(oldId: string, newId: string): void {
  const entry = bySession.get(oldId);
  if (!entry) return;

  bySession.delete(oldId);
  entry.sessionId = newId;
  bySession.set(newId, entry);
}

/**
 * For the tests: forget every server and the bridge (between two files).
 * @public They call it through require(), which Knip does not follow.
 */
export function resetForTests(): void {
  client?.disconnect();
  client = null;
  servers.clear();
  bySession.clear();
  unclaimed.clear();
}
