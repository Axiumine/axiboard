// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { SocketEvent } from '@/shell/contract';
import { needShell } from '@/shell/shell';
import type { WebSocketFactory } from './client';

// The connection on a computer: opened by the shell (desktop/src/sockets.ts),
// where it can carry headers and no rule of the page's applies to it.

type Socket = ReturnType<WebSocketFactory>;

const sockets = new Map<number, ShellSocket>();
let listening = false;

function hear(event: SocketEvent) {
  const socket = sockets.get(event.id);
  if (!socket) return;
  if (event.type === 'open') {
    socket.readyState = 1;
    socket.onopen?.({});
  } else if (event.type === 'message') {
    socket.onmessage?.({ data: event.data });
  } else if (event.type === 'error') {
    socket.onerror?.({});
  } else {
    sockets.delete(event.id);
    socket.readyState = 3;
    socket.onclose?.({ code: event.code, reason: event.reason });
  }
}

class ShellSocket implements Socket {
  binaryType = 'arraybuffer';
  readyState = 0;
  onopen: Socket['onopen'] = null;
  onmessage: Socket['onmessage'] = null;
  onclose: Socket['onclose'] = null;
  onerror: Socket['onerror'] = null;
  private readonly id: number;

  constructor(url: string, headers?: Record<string, string>) {
    const { sockets: shellSockets } = needShell();
    if (!listening) {
      listening = true;
      shellSockets.onEvent(hear);
    }
    this.id = shellSockets.open(url, headers);
    sockets.set(this.id, this);
  }

  send(data: string | Uint8Array) {
    needShell().sockets.send(this.id, data);
  }

  close(code?: number, reason?: string) {
    if (this.readyState >= 2) return;
    this.readyState = 2;
    needShell().sockets.close(this.id, code, reason);
  }
}

export const openSocket: WebSocketFactory = (url, headers) => new ShellSocket(url, headers);
