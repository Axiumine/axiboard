// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The connection to Axiboard of the IDE bridge (ide-bridge-server.ts): one at a time, and when it was last there.
import type net from 'node:net';
import { line, type BridgeMessage } from './ide-bridge-protocol';

export function createAppLink() {
  let app: net.Socket | null = null;
  let seenAt = Date.now();

  return {
    send(message: BridgeMessage): void {
      if (app && !app.destroyed) app.write(line(message));
    },
    isConnected: (): boolean => !!app,
    seenAt: (): number => seenAt,
    seen: (): void => {
      seenAt = Date.now();
    },
    /** Axiboard is on `socket` from now on; a former connection is dropped. */
    take(socket: net.Socket): void {
      if (app && app !== socket) app.destroy();
      app = socket;
    },
    /** Whether `socket` was Axiboard's connection, which is gone now. */
    lost(socket: net.Socket): boolean {
      if (app !== socket) return false;
      app = null;
      seenAt = Date.now();
      return true;
    },
    drop(): void {
      if (app) app.destroy();
    },
  };
}

export type AppLink = ReturnType<typeof createAppLink>;
