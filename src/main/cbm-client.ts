// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The app's one MCP session with codebase-memory-mcp (CBM).
//
// CBM speaks MCP over stdio: JSON-RPC 2.0, one message per line. A session is
// a small client process (~5 MB); the indexing and the graph live in CBM's
// daemon, which every CBM process of the user shares (the agents' sessions
// too). The session starts on the first call and stays up until the app
// quits; when it dies, the next call starts it again, unless it keeps dying,
// and then it waits for reset(). A call that times out is only rejected: CBM
// answers one request at a time, so a busy session says nothing. One that said
// nothing at all for minutes while it owed an answer is ended (cbm-liveness.ts),
// and reset() ends it whenever the user asks (Restart).
//
// The tools' input schemas are read once per session (tools/list): a call
// keeps only the arguments its tool declares (some refuse any other), and asks
// for `format: "json"` where the tool has it. The answer is its
// structuredContent, or its text parsed as JSON. A tool that reports an error
// (isError) rejects with a CbmError of code 'cbm-tool-error' and CBM's words.

import childProcess from 'node:child_process';
import readline from 'node:readline';
import { EventEmitter } from 'node:events';
import type { Readable, Writable } from 'node:stream';
import { createLiveness } from './cbm-liveness';

/** What locate() finds: the binary to run, or null when there is none. */
interface FoundBinary {
  path: string;
  version: string;
  ok: boolean;
  source?: string;
}

/** The process spawnImpl gives: a ChildProcess, or the tests' fake. */
interface CbmProcess {
  stdin: Writable;
  stdout: Readable;
  stderr?: Readable | null;
  stopping?: boolean;
  on(event: 'error', listener: (err: Error) => void): unknown;
  on(event: 'exit', listener: (code: number | null, signal: NodeJS.Signals | null) => void): unknown;
  kill(signal?: NodeJS.Signals): unknown;
}

type SpawnImpl = (command: string, args: string[], options: {
  cwd: string | undefined;
  env: NodeJS.ProcessEnv;
  stdio: ['pipe', 'pipe', 'pipe'];
}) => CbmProcess;

interface Logger {
  warn?: (...args: unknown[]) => void;
}

interface CbmClientOptions {
  locate: (options?: { fresh: boolean }) => FoundBinary | null;
  env?: () => NodeJS.ProcessEnv;
  cwd?: string | (() => string | undefined) | undefined;
  spawnImpl?: SpawnImpl;
  log?: Logger;
  clientInfo?: { name: string; version: string };
  callTimeoutMs?: number;
  startTimeoutMs?: number;
  hungAfterMs?: number;
  now?: () => number;
  locateTtlMs?: number;
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (err: unknown) => void;
  timer: NodeJS.Timeout;
}

/** A JSON-RPC message as read from CBM's stdout. */
interface RpcMessage {
  id?: number | string | null;
  method?: string;
  result?: unknown;
  error?: { message?: string; [field: string]: unknown };
  [field: string]: unknown;
}

interface ToolCallResult {
  content?: unknown;
  isError?: boolean;
  structuredContent?: unknown;
}

interface RequestOptions {
  timeoutMs?: number;
  /** The call asks after an index job the app follows: while such calls are made, the session may be busy with the job for long. */
  job?: boolean;
}

const PROTOCOL_VERSION = '2025-06-18';
const CALL_TIMEOUT_MS = 60_000;
const START_TIMEOUT_MS = 20_000;
// A session that owes an answer and has said nothing at all for this long is hung (cbm-liveness.ts).
const HUNG_AFTER_MS = 5 * 60_000;
const STOP_GRACE_MS = 2000;
// Crashes in this window that stop the automatic restarts until reset().
const CRASH_WINDOW_MS = 60_000;
const CRASH_LIMIT = 3;
// locate() runs the binary's --version synchronously: its answer stands this long.
const LOCATE_TTL_MS = 15_000;

class CbmError extends Error {
  // declare: no class field, so `data` is an own property only when given.
  declare code: string;
  declare data?: unknown;
  constructor(message: string, code: string, data?: unknown) {
    super(message);
    this.code = code;
    if (data !== undefined) this.data = data;
  }
}

/** A tool result as data: structuredContent, else the text as JSON, else { text }. */
function toolResult(result: ToolCallResult | null | undefined): unknown {
  const content: unknown[] = Array.isArray(result?.content) ? result.content : [];
  const text = (content as ({ type?: unknown; text?: unknown } | null)[]).filter(c => c && c.type === 'text').map(c => c!.text).join('\n');
  if (result?.isError) throw new CbmError(text.trim() || 'codebase-memory-mcp reported an error', 'cbm-tool-error');
  if (result && result.structuredContent && typeof result.structuredContent === 'object') return result.structuredContent;
  try {
    return JSON.parse(text);
  } catch {
    return { text };
  }
}

/** The arguments a tool takes (`known`, from tools/list; undefined when not read), with format: 'json' where it has one. */
function argumentsFor(known: Set<string> | undefined, args: Record<string, unknown> | null | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(args || {})) {
    if (value === undefined || key === 'format') continue;
    if (known && !known.has(key)) continue;
    out[key] = value;
  }
  if (!known || known.has('format')) out.format = 'json';
  return out;
}

type ListedTool = { name?: string; inputSchema?: { properties?: unknown } } | null | undefined;

/** The arguments each tool declares, from the answer to tools/list. */
function schemasOf(listed: { tools?: unknown } | null | undefined): Map<string, Set<string>> {
  const schemas = new Map<string, Set<string>>();
  for (const tool of (Array.isArray(listed?.tools) ? listed.tools : []) as ListedTool[]) {
    const props = tool?.inputSchema?.properties;
    if (tool?.name && props && typeof props === 'object') schemas.set(tool.name, new Set(Object.keys(props)));
  }
  return schemas;
}

interface BinaryInfo { path: string; version: string; source: string | undefined }

/** What the app shows of the session. */
function statusOf(state: { child: CbmProcess | null; serverInfo: Record<string, unknown> | null; binary: BinaryInfo | null; lastError: string | null; halted: boolean }) {
  const { child, serverInfo, binary, lastError, halted } = state;
  return {
    running: !!(child && serverInfo),
    binary: binary ? { ...binary } : null,
    server: serverInfo ? { ...serverInfo } : null,
    error: lastError,
    halted,
  };
}

/**
 * `locate()` gives the binary to run ({ path, version, ok } or null), `env()`
 * the environment for it, `cwd` its folder (or a function giving it, asked at
 * each start). `spawnImpl` is replaced in tests.
 */
function createCbmClient({
  locate,
  env = () => process.env,
  cwd = undefined,
  spawnImpl = childProcess.spawn as unknown as SpawnImpl,
  log = console,
  clientInfo = { name: 'axiboard', version: '0' },
  callTimeoutMs = CALL_TIMEOUT_MS,
  startTimeoutMs = START_TIMEOUT_MS,
  hungAfterMs = HUNG_AFTER_MS,
  now = () => Date.now(),
  locateTtlMs = LOCATE_TTL_MS,
}: CbmClientOptions = {} as CbmClientOptions) {
  const events = new EventEmitter();
  let child: CbmProcess | null = null;
  let starting: Promise<CbmProcess> | null = null;
  let binary: BinaryInfo | null = null;
  let serverInfo: Record<string, unknown> | null = null;
  let nextId = 1;
  let lastError: string | null = null;
  let crashes: number[] = [];
  let halted = false;
  let located: { at: number; found: FoundBinary | null } | null = null; // { at, found }
  let schemas = new Map<string, Set<string>>(); // tool → Set of argument names, from tools/list
  const pending = new Map<number, Pending>();
  // The app asks after a job about once a second, and each ask can wait a call's time limit.
  const liveness = createLiveness({ now, hungAfterMs, jobGraceMs: 2 * callTimeoutMs });

  /** The binary, found again at most every locateTtlMs (reset() and a start look again). */
  function find({ fresh = false }: { fresh?: boolean } = {}): FoundBinary | null {
    if (!fresh && located && now() - located.at < locateTtlMs) return located.found;
    const found = locate({ fresh });
    located = { at: now(), found };
    return found;
  }

  function crashed(): void {
    const at = now();
    crashes = crashes.filter(t => at - t < CRASH_WINDOW_MS).concat(at);
    if (crashes.length >= CRASH_LIMIT) halted = true;
  }

  function failPending(err: unknown): void {
    for (const { reject, timer } of pending.values()) {
      clearTimeout(timer);
      reject(err);
    }
    pending.clear();
  }

  function send(proc: CbmProcess, message: Record<string, unknown>): void {
    try {
      proc.stdin.write(JSON.stringify(message) + '\n');
    } catch (err) {
      log.warn?.('[cbm] write failed', (err as Error).message);
    }
  }

  function handleLine(proc: CbmProcess, line: string): void {
    if (!line.trim()) return;
    let msg: RpcMessage;
    try { msg = JSON.parse(line) as RpcMessage; } catch { return; }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return;
    liveness.heard();
    if (msg.id != null && ('result' in msg || 'error' in msg)) {
      liveness.answered(msg.id as number);
      const entry = pending.get(msg.id as number);
      if (!entry) return;
      pending.delete(msg.id as number);
      clearTimeout(entry.timer);
      if (msg.error) entry.reject(new CbmError(msg.error.message || 'codebase-memory-mcp error', 'cbm-rpc-error', msg.error));
      else entry.resolve(msg.result);
      return;
    }
    if (msg.method && msg.id != null) {
      // A request from the server: only ping is expected (no roots, no sampling).
      if (msg.method === 'ping') send(proc, { jsonrpc: '2.0', id: msg.id, result: {} });
      else send(proc, { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Method not found' } });
      return;
    }
    if (msg.method) events.emit('notification', msg);
  }

  function rawRequest(proc: CbmProcess, method: string, params: unknown, timeoutMs: number): Promise<unknown> {
    return new Promise<unknown>((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => {
        pending.delete(id);
        liveness.gaveUp(id);
        reject(new CbmError(`codebase-memory-mcp did not answer ${method} within ${Math.round(timeoutMs / 1000)} s`, 'cbm-timeout'));
        if (liveness.hung()) endHung(proc);
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      liveness.sent(id, timeoutMs);
      send(proc, { jsonrpc: '2.0', id, method, params });
    });
  }

  async function start(): Promise<CbmProcess> {
    const found = find({ fresh: true });
    if (!found) throw new CbmError('codebase-memory-mcp is not installed', 'cbm-missing');
    if (!found.ok) throw new CbmError(`codebase-memory-mcp ${found.version} is too old for this app`, 'cbm-old', { version: found.version });
    let proc: CbmProcess;
    try {
      proc = spawnImpl(found.path, [], { cwd: typeof cwd === 'function' ? cwd() : cwd, env: env(), stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (err) {
      throw new CbmError(`codebase-memory-mcp could not start: ${(err as Error).message}`, 'cbm-start');
    }
    child = proc;
    liveness.reset();
    binary = { path: found.path, version: found.version, source: found.source };
    const stderr: string[] = [];
    proc.stderr?.on('data', (d: unknown) => { if (stderr.length < 50) stderr.push(String(d)); });
    proc.stdin.on('error', () => {});
    readline.createInterface({ input: proc.stdout }).on('line', (line: string) => handleLine(proc, line));
    type Exit = { error: Error; code?: undefined; signal?: undefined } | { error?: undefined; code: number | null; signal: NodeJS.Signals | null };
    const exited = new Promise<Exit>((resolve) => {
      proc.on('error', (err) => resolve({ error: err }));
      proc.on('exit', (code, signal) => resolve({ code, signal }));
    });
    exited.then((how) => {
      if (child !== proc) return;
      child = null;
      serverInfo = null;
      const why = how.error ? how.error.message : (how.signal || `code ${how.code}`);
      const tail = stderr.join('').trim().split('\n').slice(-2).join(' ');
      lastError = `codebase-memory-mcp stopped (${why})${tail ? `: ${tail}` : ''}`;
      failPending(new CbmError(lastError, 'cbm-exited'));
      if (!proc.stopping) {
        crashed();
        log.warn?.(`[cbm] ${lastError}`);
      }
      events.emit('change');
    });
    try {
      const init = await Promise.race<unknown>([
        rawRequest(proc, 'initialize', { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo }, startTimeoutMs),
        exited.then(() => { throw new CbmError(lastError || 'codebase-memory-mcp stopped while starting', 'cbm-exited'); }),
      ]);
      send(proc, { jsonrpc: '2.0', method: 'notifications/initialized', params: {} });
      schemas = new Map();
      try {
        schemas = schemasOf(await rawRequest(proc, 'tools/list', {}, startTimeoutMs) as { tools?: unknown } | null | undefined);
      } catch (err) {
        log.warn?.('[cbm] tools/list failed; arguments are sent as given', (err as Error).message);
      }
      serverInfo = (init as { serverInfo?: Record<string, unknown> } | null | undefined)?.serverInfo || null;
      lastError = null;
      events.emit('change');
      return proc;
    } catch (caught) {
      const err = caught as CbmError;
      // A session that never answers counts like one that stops: three in a minute and it waits for reset().
      if (!proc.stopping && err.code !== 'cbm-exited') crashed();
      lastError = err.message;
      stopProcess(proc);
      throw err;
    }
  }

  function stopProcess(proc: CbmProcess | null): void {
    if (!proc) return;
    proc.stopping = true;
    if (child === proc) child = null;
    try { proc.stdin.end(); } catch {}
    const timer = setTimeout(() => { try { proc.kill('SIGKILL'); } catch {} }, STOP_GRACE_MS);
    timer.unref?.();
    proc.on?.('exit', () => clearTimeout(timer));
    try { proc.kill('SIGTERM'); } catch {}
  }

  async function ensure(): Promise<CbmProcess> {
    if (child && serverInfo && liveness.hung()) endHung(child);
    if (child && serverInfo) return child;
    if (starting) return starting;
    if (halted) throw new CbmError(lastError || 'codebase-memory-mcp keeps stopping', 'cbm-halted');
    starting = start().finally(() => { starting = null; });
    return starting;
  }

  async function request(method: string, params: unknown, { timeoutMs = callTimeoutMs, job = false }: RequestOptions = {}): Promise<unknown> {
    const proc = await ensure();
    if (job) liveness.job();
    return rawRequest(proc, method, params, timeoutMs);
  }

  /** The session ends and the calls waiting on it are told at once (they would only wait for their time-out); the next call starts a new one. */
  function endSession(proc: CbmProcess | null, err: CbmError): void {
    failPending(err);
    stopProcess(proc);
    serverInfo = null;
    events.emit('change');
  }

  /** A session that has said nothing for minutes while it owed an answer is ended. */
  function endHung(proc: CbmProcess): void {
    lastError = 'codebase-memory-mcp stopped answering';
    log.warn?.(`[cbm] ${lastError}`);
    endSession(proc, new CbmError(lastError, 'cbm-exited'));
  }

  /** Call a tool; resolves to its JSON answer. */
  async function call(tool: string, args: Record<string, unknown> = {}, opts: RequestOptions = {}): Promise<unknown> {
    await ensure();
    const result = await request('tools/call', { name: tool, arguments: argumentsFor(schemas.get(tool), args) }, opts);
    return toolResult(result as ToolCallResult | null | undefined);
  }

  /** A prompt's text: CBM's explore_codebase or review_change_impact. */
  async function prompt(name: string, args: Record<string, unknown> = {}, opts: RequestOptions = {}): Promise<string> {
    const result = await request('prompts/get', { name, arguments: args }, opts) as { messages?: unknown } | null | undefined;
    type PromptMessage = { content?: { type?: string; text?: string } } | null | undefined;
    const messages = (Array.isArray(result?.messages) ? result.messages : []) as PromptMessage[];
    return messages.map(m => (m?.content?.type === 'text' ? m.content.text : '')).filter(Boolean).join('\n\n');
  }

  /**
   * Look for the binary again; when it changed (an update, a download), the
   * running session stops and the next call starts the new one.
   */
  function refresh({ fresh = false }: { fresh?: boolean } = {}): FoundBinary | null {
    const found = find({ fresh });
    if (child && (!found || found.path !== binary?.path || found.version !== binary?.version)) {
      endSession(child, new CbmError('codebase-memory-mcp changed; ask again', 'cbm-restarting'));
    }
    return found;
  }

  /** Start again after repeated crashes or a fixed install: the session ends, busy or not, and the next call starts a new one. */
  function reset(): void {
    halted = false;
    crashes = [];
    lastError = null;
    located = null;
    refresh({ fresh: true });
    if (child) endSession(child, new CbmError('codebase-memory-mcp was restarted; ask again', 'cbm-restarting'));
  }

  function stop(): void {
    const proc = child;
    serverInfo = null;
    failPending(new CbmError('codebase-memory-mcp was stopped', 'cbm-stopped'));
    stopProcess(proc);
  }

  function status() {
    return statusOf({ child, serverInfo, binary, lastError, halted });
  }

  return { call, prompt, request, refresh, reset, stop, status, on: events.on.bind(events), off: events.off.bind(events) };
}

const api = { createCbmClient, toolResult, CbmError, PROTOCOL_VERSION };
module.exports = api;
