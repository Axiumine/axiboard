// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Remote access running: the server listening and the tunnels with it. The
// switch (main.ts), the start at launch and a change of port (ipc/remote.ts)
// all go through it, so each one gets the same: the tunnels run only while the
// server listens, and a port held by another program, or by another copy of the
// app, is tried again while access is on, since it frees up when that one
// quits and paired phones then get back in without anyone touching the switch.

import type { RemoteStatus } from './remote-server';

const RETRY_MS = 5000;

interface RunDeps {
  server: {
    start(port: number): Promise<RemoteStatus>;
    stop(): Promise<unknown>;
    status(): { running: boolean };
  };
  tunnels: { start(): void; stop(): void; portChanged(): void };
  settings: () => { enabled: boolean; port: number };
  retryMs?: number;
}

export function createRemoteAccessRun({ server, tunnels, settings, retryMs = RETRY_MS }: RunDeps) {
  let retryTimer: ReturnType<typeof setTimeout> | null = null;

  /** Forget a start that is waiting to be tried again. */
  function cancel(): void {
    clearTimeout(retryTimer as ReturnType<typeof setTimeout>);
    retryTimer = null;
  }

  /** Listen on `port`, and once it listens, `onListening`. When the port is busy, try again while access is on. */
  async function listen(port: number, onListening: () => void): Promise<RemoteStatus> {
    cancel();
    const started = await server.start(port);
    if (started.running) {
      onListening();
    } else if (settings().enabled && started.error?.includes('already in use')) {
      retryTimer = setTimeout(() => {
        if (settings().enabled && !server.status().running) void start();
      }, retryMs);
      retryTimer.unref();
    }
    return started;
  }

  /** Start the server on the port of the settings, and the tunnels when it listens. */
  function start(): Promise<RemoteStatus> {
    return listen(settings().port, () => tunnels.start());
  }

  /**
   * The server runs and is to listen on another port. The tunnels follow it
   * when it listens there; when it does not (the port is busy) they are
   * stopped, as they would point at a port nothing listens on, and start with
   * the server when a try succeeds.
   */
  async function moveTo(port: number): Promise<RemoteStatus> {
    await server.stop();
    const started = await listen(port, () => tunnels.portChanged());
    if (!started.running) tunnels.stop();
    return started;
  }

  return { start, moveTo, cancel };
}
