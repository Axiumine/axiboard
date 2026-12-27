// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The control socket of the IDE bridge (ide-bridge-server.ts): one bridge listens on it, and only who knows the
// bridge's secret is heard.
import fs from 'node:fs';
import net from 'node:net';
import { codeOf, fieldsOf } from '../common/unknown-values';
import type { AppSide } from './ide-bridge-app';
import { lineReader } from './ide-bridge-protocol';
import { sameSecret } from './ide-bridge-store';

export interface ControlSettings {
  address: string;
  platform: string;
  secret: string;
  helloTimeoutMs: number;
}

function listenOn(server: net.Server, address: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const onError = (err: Error) => {
      server.off('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.off('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(address);
  });
}

/** Does a bridge answer on this address? */
function someoneListens(address: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect(address);
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => {
      resolve(false);
    });
  });
}

/** What one connection says: the hello with the secret first, then the app's messages. */
function readConnection(socket: net.Socket, { secret, helloTimeoutMs }: ControlSettings, app: AppSide): void {
  let accepted = false;
  const hello = setTimeout(() => socket.destroy(), helloTimeoutMs);
  const read = lineReader(
    (raw) => {
      if (!accepted) {
        const m = fieldsOf(raw);
        if (m.t !== 'hello' || !sameSecret(m.secret, secret)) {
          socket.destroy();
          return;
        }
        accepted = true;
        clearTimeout(hello);
        app.welcome(socket, m.version);
        return;
      }
      app.message(raw);
    },
    () => socket.destroy(),
  );
  socket.on('data', read);
  socket.on('error', () => {});
  socket.on('close', () => {
    clearTimeout(hello);
    app.gone(socket);
  });
}

export function createControlSocket(settings: ControlSettings, app: AppSide) {
  const { address, platform } = settings;
  let control: net.Server | null = null;
  // Every connection to the control socket, accepted or not: closing the socket waits for them.
  const connections = new Set<net.Socket>();

  function onConnection(socket: net.Socket): void {
    connections.add(socket);
    socket.on('close', () => {
      connections.delete(socket);
    });
    readConnection(socket, settings, app);
  }

  /** Listen on the address; false when another bridge does. */
  async function listen(): Promise<boolean> {
    control = net.createServer(onConnection);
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
      control = net.createServer(onConnection);
      await listenOn(control, address);
    }
    if (platform !== 'win32') fs.chmodSync(address, 0o600);
    return true;
  }

  async function close(): Promise<void> {
    for (const socket of connections) socket.destroy();
    if (!control) return;
    const listening = control;
    await new Promise<void>((resolve) =>
      listening.close(() => {
        resolve();
      }),
    );
    if (platform !== 'win32') fs.rmSync(address, { force: true });
  }

  return { listen, close };
}

export type ControlSocket = ReturnType<typeof createControlSocket>;
