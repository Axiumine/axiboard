// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the parts of the IDE bridge (ide-bridge-server.ts) share.
import type { WebSocket, WebSocketServer } from 'ws';
import type { SavedServer } from './ide-bridge-protocol';

export type RpcId = number | string;

export const HOST = '127.0.0.1';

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

/** A tool call of a CLI, until it is answered. */
export interface Call {
  rpcId: RpcId;
  name: string;
  args: Record<string, unknown>;
  ws: WebSocket;
  /** Passed to Axiboard (again after it came back). */
  forwarded: boolean;
}

export interface Server extends SavedServer {
  wss: WebSocketServer;
  ws: WebSocket | null;
  calls: Map<number, Call>;
}

export interface BridgeLog {
  info(message: string): void;
  error(message: string, err?: unknown): void;
}

/** What a tool answers with. */
export const text = (value: string) => ({ content: [{ type: 'text', text: value }] });
