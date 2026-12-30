// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What Axiboard and its IDE bridge (ide-bridge-server.ts, a process of its
// own) say to each other, and where they find each other.
//
// The bridge holds the IDE servers that Claude sessions connect to (one
// WebSocket per session, CLAUDE_CODE_SSE_PORT and ~/.claude/ide/<port>.lock),
// so a session keeps its connection while Axiboard restarts. Axiboard talks to
// it over a local socket (a named pipe on Windows), one JSON message per line;
// the first one proves it may, with the secret the bridge wrote for this user.
//
// No electron import: the bridge runs this under ELECTRON_RUN_AS_NODE.
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

/** Changes when a message changes meaning: an app and a bridge that differ hand over (see ide-bridge-client.ts). */
export const BRIDGE_PROTOCOL = 1;

/** A session's server, as the bridge tells it. */
export interface BridgeServerInfo {
  key: string;
  port: number;
  folders: string[];
  /** Its CLI is connected now. */
  connected: boolean;
}

export interface RpcError {
  code: number;
  message: string;
}

/** From Axiboard to the bridge. */
export type AppMessage =
  { t: 'hello'; secret: string; protocol: number; version: string } | { t: 'open'; rid: number; key: string; folders: string[]; basePort: number } | { t: 'close'; key: string } | { t: 'reply'; key: string; callId: number; result?: unknown; error?: RpcError } | { t: 'shutdown'; handover: boolean };

/** From the bridge to Axiboard. */
export type BridgeMessage =
  | { t: 'welcome'; protocol: number; version: string; pid: number; servers: BridgeServerInfo[] }
  | { t: 'opened'; rid: number; key: string; port: number }
  | { t: 'failed'; rid: number; error: string }
  | { t: 'call'; key: string; callId: number; name: string; args: Record<string, unknown> }
  | { t: 'cli'; key: string; connected: boolean };

/** What the bridge writes for Axiboard (0600): its pid, its version and the secret of the control socket. */
export interface BridgeInfo {
  pid: number;
  protocol: number;
  version: string;
  secret: string;
}

/** A session's server as the bridge keeps it on disk (0600), to open it again after a restart of the bridge. */
export interface SavedServer {
  key: string;
  port: number;
  token: string;
  folders: string[];
}

/** The ports the bridge tries from the base one, before it takes any free one. */
export const PORT_SPAN = 200;

/** Longest line either side accepts: a diff carries a whole file. */
export const MAX_LINE = 256 * 1024 * 1024;

/** The bridge's files in the data folder. */
export function bridgeFiles(dataDir: string) {
  return {
    info: path.join(dataDir, 'ide-bridge.json'),
    state: path.join(dataDir, 'ide-bridge-state.json'),
    log: path.join(dataDir, 'ide-bridge.log'),
  };
}

/**
 * Where the bridge of a data folder listens: a socket in the folder, or in the
 * temporary folder, or in /tmp, the first whose path is short enough for a
 * socket (about 100 bytes); a named pipe on Windows.
 */
export function controlAddress(dataDir: string, platform: string = process.platform, tmpdir: string = os.tmpdir()): string {
  // nosemgrep: ajinabraham.njsscan.crypto.crypto_node.node_sha1 -- names a socket after the data folder, whose name is no secret: not a security use
  const id = crypto.createHash('sha1').update(path.resolve(dataDir)).digest('hex').slice(0, 12);
  if (platform === 'win32') return `\\\\.\\pipe\\axiboard-ide-bridge-${id}`;
  const candidates = [path.join(dataDir, 'ide-bridge.sock'), path.join(tmpdir, `axiboard-ide-${id}.sock`)];
  return candidates.find((file) => Buffer.byteLength(file) < 100) ?? `/tmp/axiboard-ide-${id}.sock`;
}

/** Calls `onMessage` with each JSON line that arrives; `onError` when a line is too long (over `maxLine`) or not JSON. */
export function lineReader(onMessage: (message: unknown) => void, onError: (reason: string) => void, maxLine: number = MAX_LINE) {
  let buffered = '';
  return (chunk: Buffer | string) => {
    buffered += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
    let at: number;
    while ((at = buffered.indexOf('\n')) >= 0) {
      const line = buffered.slice(0, at);
      buffered = buffered.slice(at + 1);
      if (!line.trim()) continue;
      let message: unknown;
      try {
        message = JSON.parse(line);
      } catch {
        onError('not JSON');
        return;
      }
      onMessage(message);
    }
    if (buffered.length > maxLine) {
      buffered = '';
      onError('line too long');
    }
  };
}

/** One message as a line. */
export function line(message: AppMessage | BridgeMessage): string {
  return `${JSON.stringify(message)}\n`;
}
