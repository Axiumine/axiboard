// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The CLIs' side of the IDE bridge (ide-bridge-server.ts): the MCP handshake it answers itself, and the tool calls
// it passes to Axiboard or answers while Axiboard is away.
import type { WebSocket } from 'ws';
import { isRecord } from '../common/unknown-values';
import { MCP_TOOLS, text } from './ide-bridge-base';
import type { BridgeLog, Call, RpcId, Server } from './ide-bridge-base';
import type { AppLink } from './ide-bridge-link';

const TOOL_NAMES = new Set(MCP_TOOLS.map((tool) => tool.name));

/** What a CLI's message may hold, before it is checked. */
interface CliMessage {
  id?: RpcId | null;
  method?: unknown;
  params?: { name?: unknown; arguments?: unknown };
}

function sendCli(ws: WebSocket, message: unknown): void {
  if (ws.readyState === 1) ws.send(JSON.stringify(message));
}

export function answer(server: Server, callId: number, reply: { result?: unknown; error?: unknown }): void {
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
export function answerAway(server: Server, callId: number, call: Call): void {
  if (call.name === 'openDiff') return; // it waits for Axiboard
  if (call.name === 'close_tab') closeDiffs(server, call.args.tab_name, false);
  if (call.name === 'closeAllDiffTabs') closeDiffs(server, null, true);
  answer(server, callId, { result: text(call.name === 'getDiagnostics' ? '[]' : 'ok') });
}

/** What the CLIs' side keeps: the connection to Axiboard, and the number of the last call. */
interface CliContext {
  link: AppLink;
  log: BridgeLog;
  lastCallId: number;
}

function forwardCall(link: AppLink, server: Server, callId: number, call: Call): void {
  call.forwarded = true;
  link.send({ t: 'call', key: server.key, callId, name: call.name, args: call.args });
}

function onToolCall(cli: CliContext, server: Server, ws: WebSocket, { rpcId, params }: { rpcId: RpcId; params: CliMessage['params'] }): void {
  const name = params?.name;
  if (typeof name !== 'string' || !TOOL_NAMES.has(name)) {
    sendCli(ws, { jsonrpc: '2.0', id: rpcId, error: { code: -32602, message: `Unknown tool: ${String(name)}` } });
    return;
  }
  const args = isRecord(params?.arguments) ? params.arguments : {};
  const callId = ++cli.lastCallId;
  const call: Call = { rpcId, name, args, ws, forwarded: false };
  server.calls.set(callId, call);
  if (cli.link.isConnected()) forwardCall(cli.link, server, callId, call);
  else answerAway(server, callId, call);
}

function onCliMessage(cli: CliContext, server: Server, ws: WebSocket, raw: string): void {
  let message: CliMessage;
  try {
    message = JSON.parse(raw) as CliMessage;
  } catch {
    return;
  }
  const { id, method, params } = message;
  if (id === undefined || id === null) return; // a notification
  switch (method) {
    case 'initialize':
      sendCli(ws, { jsonrpc: '2.0', id, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'Axiboard', version: '1.0.0' } } });
      break;
    case 'tools/list':
      sendCli(ws, { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } });
      break;
    case 'tools/call':
      onToolCall(cli, server, ws, { rpcId: id, params });
      break;
    default:
      sendCli(ws, { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${String(method)}` } });
  }
}

/** Listens to the CLIs that connect to a server. */
function wireServer(cli: CliContext, server: Server): void {
  const { link, log } = cli;
  server.wss.on('connection', (ws, req) => {
    if (req.headers['x-claude-code-ide-authorization'] !== server.token) {
      ws.close(4001, 'Unauthorized');
      return;
    }
    if (server.ws) {
      try {
        server.ws.close();
      } catch {
        /* It is gone already. */
      }
    }
    server.ws = ws;
    link.send({ t: 'cli', key: server.key, connected: true });
    // A Buffer, as ws gives a message unless its binaryType says otherwise.
    ws.on('message', (data: Buffer) => {
      onCliMessage(cli, server, ws, data.toString());
    });
    ws.on('close', () => {
      // Its calls can no longer be answered: a CLI that comes back asks again.
      for (const [callId, call] of [...server.calls]) if (call.ws === ws) server.calls.delete(callId);
      if (server.ws === ws) {
        server.ws = null;
        link.send({ t: 'cli', key: server.key, connected: false });
      }
    });
    ws.on('error', () => {});
  });
  server.wss.on('error', (err) => {
    log.error(`server ${server.port} failed`, err);
  });
}

export function createCliSide(link: AppLink, log: BridgeLog) {
  const cli: CliContext = { link, log, lastCallId: 0 };
  return {
    forward: (server: Server, callId: number, call: Call): void => {
      forwardCall(link, server, callId, call);
    },
    wire: (server: Server): void => {
      wireServer(cli, server);
    },
  };
}

export type CliSide = ReturnType<typeof createCliSide>;
