// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Second windows on this engine (link/window-wire.ts), each let in by the person's yes (window-door.ts): it gets a link of
// its own, as the first window's, so it attaches its own terminals, has its own size and says what it looks at. It gets
// nothing the first has not, and it ends with it.
import { isList } from '@axiboard/shared/is-record';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import type { Engine } from '../link/link';
import { lineOf, readMessages, windowSocket, type AskListener } from '../link/window-wire';
import type { LocalLink, RawCalls } from './link';
import { createDoor, WAITS, type Waits } from './window-door';

interface WindowsDeps {
  readonly dataDir: string;
  readonly version: string;
  /** A link for one more window; `buffered` is what waits to be read by it. */
  readonly open: (buffered: () => number) => LocalLink;
  readonly onAlert: NonNullable<Engine['onAlert']>;
  readonly log: { warn: (...data: unknown[]) => void };
  /** Who asks the person in the first window, or null while it cannot. */
  readonly asker: () => AskListener | null;
  /** Shorter ones for a test. */
  readonly waits?: Waits;
}

type Message = Readonly<Record<string, unknown>>;

/** The files a window has watched: those it leaves watched as it goes are let go. */
function watchesOf(raw: RawCalls) {
  const watched: string[] = [];
  return {
    note: (method: string, file: unknown): void => {
      if (typeof file !== 'string') return;
      if (method === 'watch-file') watched.push(file);
      else if (method === 'unwatch-file' && watched.includes(file)) watched.splice(watched.indexOf(file), 1);
    },
    release: (): void => {
      for (const file of watched.splice(0)) raw.computer('unwatch-file', [file]).catch(() => undefined);
    },
  };
}

async function answerOf(raw: RawCalls, { id, kind }: Message, method: string, params: readonly unknown[]): Promise<object> {
  try {
    return { id, ok: await (kind === 'computer' ? raw.computer : raw.request)(method, [...params]) };
  } catch (error) {
    return { id, error: error instanceof Error ? error.message : String(error) };
  }
}

/** Serves one window; answers how to let it go. */
function serve(socket: net.Socket, { version, dataDir, open, onAlert }: WindowsDeps): () => void {
  const { link, raw, close } = open(() => socket.writableLength);
  const send = (message: object): void => {
    // Gone while it was answered.
    if (!socket.destroyed) socket.write(lineOf(message));
  };
  send({ hello: { version, dataDir, methods: raw.methods() } });
  const offEvent = link.onEvent(({ event, args }) => send({ event, args }));
  const offAlert = onAlert((alert) => send({ alert }));
  const watches = watchesOf(raw);
  readMessages(socket, (message) => {
    const { method, params } = message;
    if (typeof method !== 'string' || !isList(params)) {
      socket.destroy();
      return;
    }
    watches.note(method, params[0]);
    void answerOf(raw, message, method, params).then(send);
  });
  let gone = false;
  return () => {
    if (gone) return;
    gone = true;
    offEvent();
    offAlert();
    watches.release();
    close();
    socket.destroy();
  };
}

/** Where the socket of the windows goes, in a folder closed to others before the socket is made. */
function socketPlace(dataDir: string): string {
  const file = windowSocket(dataDir);
  const folder = path.dirname(file);
  fs.mkdirSync(folder, { recursive: true });
  fs.chmodSync(folder, 0o700);
  // Of a first window that was killed: the data folder is this one's alone now.
  fs.rmSync(file, { force: true });
  return file;
}

function listen(file: string, deps: WindowsDeps): () => void {
  const windows = new Set<() => void>();
  const door = createDoor({ version: deps.version, asker: deps.asker, waits: deps.waits ?? WAITS });
  const server = net.createServer((socket) => {
    // A window that is gone mid-write is no error of the program: 'close' follows.
    socket.on('error', socket.destroy.bind(socket));
    // Until the yes there is nothing of it to let go but the connection.
    let leave = (): void => {
      socket.destroy();
    };
    const shut = (): void => leave();
    windows.add(shut);
    socket.on('close', () => {
      windows.delete(shut);
      shut();
    });
    door(socket, () => {
      leave = serve(socket, deps);
    });
  });
  // As for a data folder whose path is longer than a socket's may be.
  server.on('error', (error) => deps.log.warn('[windows] no second window', error));
  server.listen(file, () => {
    try {
      fs.chmodSync(file, 0o600);
    } catch (error) {
      // Thrown from here it would end the program. The folder is closed to others already, but both locks or none.
      server.close();
      deps.log.warn('[windows] no second window', error);
    }
  });
  // The engine keeps the program running, not this.
  server.unref();
  return () => {
    server.close();
    // Let go at once, while the engine is there: a socket says 'close' only later.
    for (const shut of windows) shut();
  };
}

/** Serves second windows until the answered function is called. */
export function serveWindows(deps: WindowsDeps): () => void {
  try {
    return listen(socketPlace(deps.dataDir), deps);
  } catch (error) {
    // As on a file system with no modes: the program runs as before, with one window.
    deps.log.warn('[windows] no second window', error);
    return () => undefined;
  }
}
