// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The IDE bridge: a process of its own (ide-bridge.ts) that holds the IDE
// servers of the Claude sessions, so they stay connected while Axiboard quits
// and starts again. One bridge per data folder.
//
// For each session it listens on a port of 127.0.0.1 (from the base port of
// the settings, the first one free) and writes ~/.claude/ide/<port>.lock with
// a token of its own: Claude reads the port from CLAUDE_CODE_SSE_PORT and the
// token from that file. Claude only reconnects to a server that is back within
// about ten seconds, so the server must not go away with Axiboard.
//
// It answers the MCP handshake (initialize, tools/list) itself and passes the
// tool calls to Axiboard (mcp-bridge.ts), which shows the diffs and the files.
// While Axiboard is away, a diff waits and is passed again when it comes back;
// closing a diff tab closes those waiting, a file opened is let go, and there
// are no diagnostics.
//
// It keeps its servers in a file (0600), with their tokens, so another bridge
// opens them again on the same ports: after a crash, or when Axiboard brings a
// newer bridge (shutdown with a handover keeps the ports' lock files). It ends
// by itself when it has no server and nobody connected.
//
// Nothing of a token, a diff or a file is ever logged.
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import type { WebSocket } from 'ws';
import { codeOf, fieldsOf, isRecord, messageOf, isList } from '../common/unknown-values';
import { isFromApp, type FromApp } from './ide-bridge-incoming';
import { BRIDGE_PROTOCOL, PORT_SPAN, bridgeFiles, controlAddress, line, lineReader, type BridgeInfo, type BridgeMessage, type BridgeServerInfo, type SavedServer } from './ide-bridge-protocol';
import { listeningPort } from './listening-port';

type RpcId = number | string;

/** The tools a Claude CLI is offered, as a VS Code extension offers them. */
export const MCP_TOOLS = [
  {
    name: 'openDiff',
    description: 'Open a diff view for a file edit',
    inputSchema: {
      type: 'object',
      properties: {
        old_file_path: { type: 'string' },
        new_file_path: { type: 'string' },
        new_file_contents: { type: 'string' },
        tab_name: { type: 'string' },
      },
      required: ['old_file_path', 'new_file_path', 'new_file_contents', 'tab_name'],
    },
  },
  {
    name: 'openFile',
    description: 'Open a file in the editor',
    inputSchema: {
      type: 'object',
      properties: {
        filePath: { type: 'string' },
        preview: { type: 'boolean' },
        startText: { type: 'string' },
        endText: { type: 'string' },
        selectToEndOfLine: { type: 'boolean' },
        makeFrontmost: { type: 'boolean' },
      },
      required: ['filePath'],
    },
  },
  {
    name: 'close_tab',
    description: 'Close a specific diff tab by name',
    inputSchema: {
      type: 'object',
      properties: { tab_name: { type: 'string' } },
      required: ['tab_name'],
    },
  },
  {
    name: 'closeAllDiffTabs',
    description: 'Close all open diff tabs',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'getDiagnostics',
    description: 'Get diagnostics for a file',
    inputSchema: {
      type: 'object',
      properties: { uri: { type: 'string' } },
    },
  },
];

const TOOL_NAMES = new Set(MCP_TOOLS.map(tool => tool.name));

const HOST = '127.0.0.1';

/** A tool call of a CLI, until it is answered. */
interface Call {
  rpcId: RpcId;
  name: string;
  args: Record<string, unknown>;
  ws: WebSocket;
  /** Passed to Axiboard (again after it came back). */
  forwarded: boolean;
}

interface Server extends SavedServer {
  wss: WebSocketServer;
  ws: WebSocket | null;
  calls: Map<number, Call>;
}

export interface BridgeLog {
  info(message: string): void;
  error(message: string, err?: unknown): void;
}

export interface BridgeOptions {
  dataDir: string;
  /** Where Claude looks for IDE lock files (~/.claude/ide). */
  ideDir: string;
  /** The app version it was built with: Axiboard replaces a bridge of another. */
  version: string;
  log: BridgeLog;
  /** The bridge is done: end the process. */
  exit(code: number): void;
  platform?: string;
  /** No server and nobody connected: end after this long. */
  idleMs?: number;
  /** Axiboard away and no CLI connected: close everything after this long. */
  awayMs?: number;
  checkEveryMs?: number;
  helloTimeoutMs?: number;
}

const text = (value: string) => ({ content: [{ type: 'text', text: value }] });

/** Write a file only this user can read, whole or not at all. */
function writePrivately(file: string, data: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${crypto.randomUUID()}.tmp`;
  const fd = fs.openSync(temporary, 'wx', 0o600);
  try {
    try {
      fs.fchmodSync(fd, 0o600);
      fs.writeFileSync(fd, data);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temporary, file);
  } catch (err) {
    try { fs.rmSync(temporary, { force: true }); } catch {}
    throw err;
  }
}

function sameSecret(a: unknown, b: string): boolean {
  if (typeof a !== 'string' || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

function isSaved(value: unknown): value is SavedServer {
  const v = fieldsOf(value);
  return typeof v.key === 'string' && typeof v.port === 'number' && Number.isInteger(v.port) && v.port > 0 && v.port < 65536
    && typeof v.token === 'string' && v.token.length > 0 && isList(v.folders) && v.folders.every(f => typeof f === 'string');
}

/** Listen on `port` (0: any free one); resolves the server, or rejects with the error. */
function listenWs(port: number): Promise<WebSocketServer> {
  return new Promise((resolve, reject) => {
    const wss = new WebSocketServer({
      port,
      host: HOST,
      handleProtocols: (protocols) => (protocols.has('mcp') ? 'mcp' : false),
    });
    const onError = (err: Error) => {
      wss.off('listening', onListening);
      try { wss.close(); } catch {}
      reject(err);
    };
    const onListening = () => {
      wss.off('error', onError);
      resolve(wss);
    };
    wss.once('error', onError);
    wss.once('listening', onListening);
  });
}

function listenOn(server: net.Server, address: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const onError = (err: Error) => { server.off('listening', onListening); reject(err); };
    const onListening = () => { server.off('error', onError); resolve(); };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(address);
  });
}

/** Does a bridge answer on this address? */
function someoneListens(address: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect(address);
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('error', () => resolve(false));
  });
}

export function createIdeBridge(opts: BridgeOptions) {
  const { dataDir, ideDir, version, log } = opts;
  const platform = opts.platform ?? process.platform;
  const idleMs = opts.idleMs ?? 60_000;
  const awayMs = opts.awayMs ?? 2 * 60 * 60_000;
  const checkEveryMs = opts.checkEveryMs ?? 15_000;
  const helloTimeoutMs = opts.helloTimeoutMs ?? 5_000;
  const files = bridgeFiles(dataDir);
  const address = controlAddress(dataDir, platform);
  const secret = crypto.randomBytes(32).toString('hex');

  const servers = new Map<string, Server>();
  let control: net.Server | null = null;
  // Every connection to the control socket, accepted or not: closing the socket waits for them.
  const connections = new Set<net.Socket>();
  let app: net.Socket | null = null;
  let appSeenAt = Date.now();
  let idleSince: number | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let nextCallId = 0;
  let stopping = false;

  // ── Files ─────────────────────────────────────────────────────────

  function saveState(): void {
    if (!servers.size) {
      fs.rmSync(files.state, { force: true });
      return;
    }
    const saved: SavedServer[] = [...servers.values()].map(({ key, port, token, folders }) => ({ key, port, token, folders }));
    writePrivately(files.state, JSON.stringify(saved));
  }

  function readState(): SavedServer[] {
    try {
      const list: unknown = JSON.parse(fs.readFileSync(files.state, 'utf8'));
      return isList(list) ? list.filter(isSaved) : [];
    } catch {
      return [];
    }
  }

  const lockPath = (port: number) => path.join(ideDir, `${port}.lock`);

  function writeLock(server: SavedServer): void {
    const lock = {
      pid: process.pid,
      workspaceFolders: server.folders,
      ideName: 'Axiboard',
      transport: 'ws',
      runningInWindows: false,
      authToken: server.token,
    };
    writePrivately(lockPath(server.port), JSON.stringify(lock));
  }

  /** Remove a port's lock file, if it is still this server's (another IDE may have the port by now). */
  function removeLock(server: SavedServer): void {
    try {
      const lock = JSON.parse(fs.readFileSync(lockPath(server.port), 'utf8')) as { authToken?: unknown };
      if (lock.authToken === server.token) fs.unlinkSync(lockPath(server.port));
    } catch {}
  }

  // ── The CLIs ──────────────────────────────────────────────────────

  function sendCli(ws: WebSocket, message: unknown): void {
    if (ws.readyState === 1) ws.send(JSON.stringify(message));
  }

  function answer(server: Server, callId: number, reply: { result?: unknown; error?: unknown }): void {
    const call = server.calls.get(callId);
    if (!call) return;
    server.calls.delete(callId);
    if (reply.error) sendCli(call.ws, { jsonrpc: '2.0', id: call.rpcId, error: reply.error });
    else sendCli(call.ws, { jsonrpc: '2.0', id: call.rpcId, result: reply.result });
  }

  /** Close the diffs waiting here: the one of `tabName`, or every one. As VS Code does, a closed tab keeps the edit. */
  function closeDiffs(server: Server, tabName: unknown, all: boolean): void {
    for (const [callId, call] of [...server.calls]) {
      if (call.name !== 'openDiff') continue;
      if (!all && call.args.tab_name !== tabName) continue;
      answer(server, callId, { result: text('TAB_CLOSED') });
      if (!all) break;
    }
  }

  /** A call while Axiboard is away. */
  function answerAway(server: Server, callId: number, call: Call): void {
    switch (call.name) {
      case 'openDiff':
        return; // it waits for Axiboard
      case 'close_tab':
        closeDiffs(server, call.args.tab_name, false);
        return answer(server, callId, { result: text('ok') });
      case 'closeAllDiffTabs':
        closeDiffs(server, null, true);
        return answer(server, callId, { result: text('ok') });
      case 'getDiagnostics':
        return answer(server, callId, { result: text('[]') });
      default:
        return answer(server, callId, { result: text('ok') });
    }
  }

  function forward(server: Server, callId: number, call: Call): void {
    call.forwarded = true;
    sendApp({ t: 'call', key: server.key, callId, name: call.name, args: call.args });
  }

  function onToolCall(server: Server, ws: WebSocket, rpcId: RpcId, params: { name?: unknown; arguments?: unknown } | undefined): void {
    const name = params?.name;
    if (typeof name !== 'string' || !TOOL_NAMES.has(name)) {
      sendCli(ws, { jsonrpc: '2.0', id: rpcId, error: { code: -32602, message: `Unknown tool: ${String(name)}` } });
      return;
    }
    const args = isRecord(params?.arguments) ? params.arguments : {};
    const callId = ++nextCallId;
    const call: Call = { rpcId, name, args, ws, forwarded: false };
    server.calls.set(callId, call);
    if (app) forward(server, callId, call);
    else answerAway(server, callId, call);
  }

  function onCliMessage(server: Server, ws: WebSocket, raw: string): void {
    let message: { id?: RpcId | null; method?: unknown; params?: { name?: unknown; arguments?: unknown } };
    try {
      message = JSON.parse(raw);
    } catch {
      return;
    }
    const { id, method, params } = message;
    if (id === undefined || id === null) return; // a notification
    switch (method) {
      case 'initialize':
        return sendCli(ws, { jsonrpc: '2.0', id, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'Axiboard', version: '1.0.0' } } });
      case 'tools/list':
        return sendCli(ws, { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } });
      case 'tools/call':
        return onToolCall(server, ws, id, params);
      default:
        return sendCli(ws, { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${String(method)}` } });
    }
  }

  function wire(server: Server): void {
    server.wss.on('connection', (ws, req) => {
      if (req.headers['x-claude-code-ide-authorization'] !== server.token) {
        ws.close(4001, 'Unauthorized');
        return;
      }
      if (server.ws) { try { server.ws.close(); } catch {} }
      server.ws = ws;
      sendApp({ t: 'cli', key: server.key, connected: true });
      ws.on('message', (data) => onCliMessage(server, ws, data.toString()));
      ws.on('close', () => {
        // Its calls can no longer be answered: a CLI that comes back asks again.
        for (const [callId, call] of [...server.calls]) if (call.ws === ws) server.calls.delete(callId);
        if (server.ws === ws) {
          server.ws = null;
          sendApp({ t: 'cli', key: server.key, connected: false });
        }
      });
      ws.on('error', () => {});
    });
    server.wss.on('error', (err) => log.error(`server ${server.port} failed`, err));
  }

  /** Open a server on the first of `ports` that is free. */
  async function openServer(saved: SavedServer, ports: number[]): Promise<Server> {
    let lastError: unknown = null;
    for (const port of ports) {
      try {
        const wss = await listenWs(port);
        const server: Server = { ...saved, port: listeningPort(wss), wss, ws: null, calls: new Map() };
        wire(server);
        return server;
      } catch (err) {
        lastError = err;
        const code = codeOf(err);
        if (code !== 'EADDRINUSE' && code !== 'EACCES') throw err;
      }
    }
    throw lastError; // `ports` is never empty (candidatePorts ends with 0), so every path here has failed once
  }

  /**
   * Close a server. Its session has ended, and its diffs are closed as tabs
   * are; on a handover nothing is answered (the CLI asks the next bridge
   * again) and the lock file stays.
   */
  function closeServer(server: Server, { handover }: { handover: boolean }): void {
    servers.delete(server.key);
    if (!handover) for (const callId of [...server.calls.keys()]) answer(server, callId, { result: text('TAB_CLOSED') });
    server.calls.clear();
    if (server.ws) { try { server.ws.terminate(); } catch {} }
    for (const client of server.wss.clients) { try { client.terminate(); } catch {} }
    try { server.wss.close(); } catch {}
    if (!handover) removeLock(server);
  }

  /** The ports a new server tries: from the base one up, those this bridge does not use; then any. */
  function candidatePorts(basePort: unknown): number[] {
    const used = new Set([...servers.values()].map(s => s.port));
    const ports: number[] = [];
    if (typeof basePort === 'number' && Number.isInteger(basePort) && basePort >= 1024 && basePort <= 65535) {
      for (let port = basePort; port < Math.min(65536, basePort + PORT_SPAN); port++) if (!used.has(port)) ports.push(port);
    }
    ports.push(0);
    return ports;
  }

  // ── Axiboard ──────────────────────────────────────────────────────

  function sendApp(message: BridgeMessage): void {
    if (app && !app.destroyed) app.write(line(message));
  }

  function serverList(): BridgeServerInfo[] {
    return [...servers.values()].map(s => ({ key: s.key, port: s.port, folders: s.folders, connected: !!s.ws }));
  }

  // Without its lock file no CLI finds the server: it does not stay open.
  function writeLockOrClose(server: Server): void {
    try { writeLock(server); } catch (err) { try { server.wss.close(); } catch {} throw err; }
  }

  async function onOpen(m: Extract<FromApp, { t: 'open' }>): Promise<void> {
    const existing = servers.get(m.key);
    if (existing) return sendApp({ t: 'opened', rid: m.rid, key: m.key, port: existing.port });
    try {
      const folders = isList(m.folders) ? m.folders.filter((f): f is string => typeof f === 'string') : [];
      const server = await openServer({ key: m.key, port: 0, token: crypto.randomUUID(), folders }, candidatePorts(m.basePort));
      writeLockOrClose(server);
      servers.set(server.key, server);
      saveState();
      log.info(`opened a server on port ${server.port}`);
      sendApp({ t: 'opened', rid: m.rid, key: m.key, port: server.port });
    } catch (err) {
      log.error('could not open a server', err);
      sendApp({ t: 'failed', rid: m.rid, error: messageOf(err) });
    }
  }

  function onAppMessage(m: FromApp): void {
    switch (m.t) {
      case 'open':
        void onOpen(m);
        return;
      case 'close': {
        const server = servers.get(m.key);
        if (server) {
          closeServer(server, { handover: false });
          saveState();
          log.info(`closed the server on port ${server.port}`);
        }
        return;
      }
      case 'reply': {
        const server = servers.get(m.key);
        if (server && Number.isInteger(m.callId)) answer(server, m.callId, { result: m.result, error: m.error });
        return;
      }
      case 'shutdown':
        void shutdown(!!m.handover);
    }
  }

  function onAppGone(socket: net.Socket): void {
    if (app !== socket) return;
    app = null;
    appSeenAt = Date.now();
    log.info('Axiboard disconnected');
    // What it was answering it will not: a diff waits for the next one, the rest is answered here.
    for (const server of servers.values()) {
      for (const [callId, call] of [...server.calls]) {
        if (call.forwarded && call.name !== 'openDiff') answerAway(server, callId, call);
      }
    }
  }

  function onControlConnection(socket: net.Socket): void {
    connections.add(socket);
    let accepted = false;
    const hello = setTimeout(() => socket.destroy(), helloTimeoutMs);
    const read = lineReader((raw) => {
      if (!accepted) {
        const m = fieldsOf(raw);
        if (m.t !== 'hello' || !sameSecret(m.secret, secret)) {
          socket.destroy();
          return;
        }
        accepted = true;
        clearTimeout(hello);
        if (app && app !== socket) app.destroy();
        app = socket;
        log.info(`Axiboard ${String(m.version)} connected`);
        sendApp({ t: 'welcome', protocol: BRIDGE_PROTOCOL, version, pid: process.pid, servers: serverList() });
        // The diffs that wait, again: Axiboard shows them now.
        for (const server of servers.values()) {
          for (const [callId, call] of server.calls) if (call.name === 'openDiff') forward(server, callId, call);
        }
        return;
      }
      [raw].filter(isFromApp).forEach(onAppMessage); // one that is not a message of the app is dropped
    }, () => socket.destroy());
    socket.on('data', read);
    socket.on('error', () => {});
    socket.on('close', () => {
      connections.delete(socket);
      clearTimeout(hello);
      onAppGone(socket);
    });
  }

  async function listenControl(): Promise<boolean> {
    control = net.createServer(onControlConnection);
    try {
      await listenOn(control, address);
    } catch (err) {
      if (codeOf(err) !== 'EADDRINUSE') throw err;
      if (await someoneListens(address)) {
        control = null;
        return false;
      }
      // A socket file a bridge that crashed left behind.
      if (platform !== 'win32') fs.rmSync(address, { force: true });
      control = net.createServer(onControlConnection);
      await listenOn(control, address);
    }
    if (platform !== 'win32') fs.chmodSync(address, 0o600);
    return true;
  }

  // ── Life ──────────────────────────────────────────────────────────

  function check(): void {
    if (stopping) return;
    const now = Date.now();
    if (!servers.size && !app) {
      idleSince ??= now;
      if (now - idleSince >= idleMs) void shutdown(false);
      return;
    }
    idleSince = null;
    if (!app && now - appSeenAt >= awayMs && ![...servers.values()].some(s => s.ws)) {
      log.info('Axiboard has been away too long and no session is connected');
      void shutdown(false);
    }
  }

  /**
   * Listen for Axiboard and open again the servers a former bridge kept.
   * Resolves false when another bridge already runs for this data folder.
   */
  async function start(): Promise<boolean> {
    fs.mkdirSync(dataDir, { recursive: true });
    if (!(await listenControl())) return false;
    const info: BridgeInfo = { pid: process.pid, protocol: BRIDGE_PROTOCOL, version, secret };
    writePrivately(files.info, JSON.stringify(info));
    for (const saved of readState()) {
      try {
        const server = await openServer(saved, [saved.port]);
        servers.set(server.key, server);
        writeLock(server);
      } catch (err) {
        log.error(`could not open port ${saved.port} again`, err);
        removeLock(saved);
      }
    }
    saveState();
    appSeenAt = Date.now();
    timer = setInterval(check, checkEveryMs);
    log.info(`started (pid ${process.pid}, ${servers.size} server(s) kept)`);
    return true;
  }

  /**
   * End the bridge. With `handover` the servers' lock files and the saved
   * servers stay, for the bridge that comes next; without, all of it goes.
   */
  async function shutdown(handover: boolean): Promise<void> {
    if (stopping) return;
    stopping = true;
    if (timer) clearInterval(timer);
    for (const server of [...servers.values()]) closeServer(server, { handover });
    if (!handover) fs.rmSync(files.state, { force: true });
    if (app) app.destroy();
    for (const socket of connections) socket.destroy();
    if (control) {
      const listening = control;
      await new Promise<void>((resolve) => listening.close(() => resolve()));
      if (platform !== 'win32') fs.rmSync(address, { force: true });
    }
    try {
      const info = JSON.parse(fs.readFileSync(files.info, 'utf8')) as BridgeInfo;
      if (info.secret === secret) fs.rmSync(files.info, { force: true });
    } catch {}
    log.info(handover ? 'handed over' : 'stopped');
    opts.exit(0);
  }

  return {
    start,
    shutdown,
    address,
    /** For the tests: the servers open now. */
    servers: serverList,
  };
}
