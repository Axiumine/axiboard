// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { SocketEvent } from '../../src/shell/contract';

// The connections to a paired computer. Here and not in the page: the page's
// WebSocket sends no headers (ngrok's free plan needs one) and answers to
// Chromium's rules on the local network; this one is throttled by neither.

/** What is used of the ws package. */
export interface WsSocket {
  readyState: number;
  binaryType: string;
  on(event: 'open' | 'error', listener: () => void): void;
  on(event: 'message', listener: (data: Uint8Array, isBinary: boolean) => void): void;
  on(event: 'close', listener: (code: number, reason: Uint8Array) => void): void;
  send(data: string | Uint8Array): void;
  close(code?: number, reason?: string): void;
  terminate(): void;
}
export type WsConstructor = new (url: string, options: { headers?: Record<string, string>; maxPayload: number; perMessageDeflate: boolean; handshakeTimeout: number }) => WsSocket;

// The computer's own limit for a message (remote-server.ts), with room for its answer's envelope.
const MAX_FRAME_BYTES = 32 * 1024 * 1024;

/** Whether this is an address of a computer's remote access, the only thing the app connects to. */
export function isRemoteAccessUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 4096) return false;
  try {
    const url = new URL(value);
    return (url.protocol === 'ws:' || url.protocol === 'wss:') && url.pathname === '/remote' && !url.username && !url.password;
  } catch {
    return false;
  }
}

/** The headers the app sends: plain names and values. */
function cleanHeaders(headers: unknown): Record<string, string> | undefined {
  if (!headers || typeof headers !== 'object') return undefined;
  return Object.fromEntries(Object.entries(headers).filter(([name, value]) => /^[A-Za-z0-9-]{1,64}$/.test(name) && typeof value === 'string' && /^[\x20-\x7e]{0,256}$/.test(value)));
}

export function createSockets({ WebSocket, emit }: { WebSocket: WsConstructor; emit: (event: SocketEvent) => void }) {
  const open = new Map<number, WsSocket>();

  return {
    open(id: number, url: string, headers?: Record<string, string>) {
      const failed = () => {
        emit({ id, type: 'error' });
        emit({ id, type: 'close', code: 1006, reason: '' });
      };
      if (open.has(id) || !isRemoteAccessUrl(url)) return failed();
      let socket: WsSocket;
      try {
        socket = new WebSocket(url, { headers: cleanHeaders(headers), maxPayload: MAX_FRAME_BYTES, perMessageDeflate: false, handshakeTimeout: 15_000 });
      } catch {
        return failed();
      }
      socket.binaryType = 'nodebuffer';
      open.set(id, socket);
      // The page counts its ids from the start again when it loads again: one closed with the last page says nothing to this one.
      const current = () => open.get(id) === socket;
      socket.on('open', () => {
        if (current()) emit({ id, type: 'open' });
      });
      socket.on('error', () => {
        if (current()) emit({ id, type: 'error' });
      });
      socket.on('message', (data, isBinary) => {
        if (current()) emit({ id, type: 'message', data: isBinary ? new Uint8Array(data) : Buffer.from(data).toString('utf8') });
      });
      socket.on('close', (code, reason) => {
        if (!current()) return;
        open.delete(id);
        emit({ id, type: 'close', code, reason: Buffer.from(reason).toString('utf8') });
      });
    },
    send(id: number, data: string | Uint8Array) {
      const socket = open.get(id);
      if (socket?.readyState === 1) socket.send(data);
    },
    close(id: number, code?: number, reason?: string) {
      const socket = open.get(id);
      if (!socket) return;
      try {
        socket.close(code, reason);
      } catch {
        socket.terminate();
      }
    },
    /** The page went away (closed, or loaded again): its connections with it. */
    closeAll() {
      for (const socket of open.values()) socket.terminate();
      open.clear();
    },
  };
}
