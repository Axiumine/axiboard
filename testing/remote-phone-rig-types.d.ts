// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The types of testing/remote-phone-rig.js.
import type { WebSocket } from 'ws';
import type { RemoteProtocol } from '../shared/src/remote-protocol';

/** What the server sends a paired phone. */
export interface Received {
  event?: string;
  id?: number;
  args?: unknown[];
  result?: unknown;
  error?: unknown;
}

/** A phone of the tests: its socket, the requests that wait for an answer and, once paired, its channel and the hello. */
export interface Phone {
  ws: WebSocket;
  replies: Map<number | undefined, (message: Received) => void>;
  nextId: number;
  channel?: ReturnType<RemoteProtocol['createChannel']>;
  hello?: unknown;
}
