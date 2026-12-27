// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The connection to the IDE bridge (ide-bridge-client.ts): made, kept, and made again when it goes.
import type net from 'node:net';
import { isRecord } from '../common/unknown-values';
import type { FromBridge } from './ide-bridge-incoming';
import type { Openings } from './ide-bridge-opening';
import { BRIDGE_PROTOCOL, line } from './ide-bridge-protocol';
import type { AppMessage, BridgeServerInfo } from './ide-bridge-protocol';
import { handshake, type Inbox, type Reach, type Welcome } from './ide-bridge-reach';

/** Attempts in a row before it stops trying by itself. */
const MAX_RETRIES = 6;

export interface ConnectionDeps {
  /** The app's version: a bridge of another one is replaced. */
  version: string;
  log: { info(message: string): void; error(message: string, err?: unknown): void };
  reach: Reach;
  openings: Openings;
  onCall: (key: string, callId: number, name: string, args: Record<string, unknown>) => void;
  onWelcome: ((servers: BridgeServerInfo[]) => void) | undefined;
  onCli: ((key: string, connected: boolean) => void) | undefined;
}

/** A connection that answered the hello. */
interface Greeted {
  socket: net.Socket;
  welcome: Welcome;
  inbox: Inbox;
}

/** The connection as it is now. */
interface State {
  socket: net.Socket | null;
  welcome: Welcome | null;
  stopped: boolean;
}

function dispatch({ openings, onCall, onCli }: ConnectionDeps, message: FromBridge): void {
  switch (message.t) {
    case 'opened':
    case 'failed':
      openings.answered(message);
      return;
    case 'call':
      onCall(message.key, message.callId, message.name, isRecord(message.args) ? message.args : {});
      return;
    case 'cli':
      onCli?.(message.key, message.connected);
  }
}

/** Says hello on a connection just made; null when there is none, or it does not answer. */
async function greet(deps: ConnectionDeps, state: State, s: net.Socket | null): Promise<Greeted | null> {
  if (!s || state.stopped) {
    s?.destroy();
    return null;
  }
  const info = deps.reach.readInfo();
  if (!info) {
    s.destroy();
    return null;
  }
  const inbox: Inbox = { queued: [], live: false };
  const welcome = await handshake(s, {
    secret: info.secret,
    version: deps.version,
    inbox,
    dispatch: (message) => {
      dispatch(deps, message);
    },
  });
  return welcome ? { socket: s, welcome, inbox } : null;
}

/** A bridge of another version hands its servers over: it is told to, and waited for until it is gone. */
async function handOver(reach: Reach, s: net.Socket): Promise<void> {
  s.write(line({ t: 'shutdown', handover: true }));
  await new Promise<void>((resolve) => {
    if (s.destroyed) resolve();
    else
      s.once('close', () => {
        resolve();
      });
  });
  await reach.waitUntilGone();
}

/** Connects once: to the bridge that runs, or to one of ours that it makes way for. */
async function connectOnce(deps: ConnectionDeps, state: State, adopt: (greeted: Greeted) => void): Promise<boolean> {
  const { reach, log, version } = deps;
  const first = await greet(deps, state, (await reach.tryConnect()) ?? (await reach.startBridge()));
  if (!first) return false;
  const w = first.welcome;
  if (w.protocol === BRIDGE_PROTOCOL && w.version === version) {
    adopt(first);
    log.info(`[ide-bridge] connected (bridge pid ${w.pid}, ${w.servers.length} server(s))`);
    return true;
  }
  // Another version: it hands its servers over to a bridge of ours.
  log.info(`[ide-bridge] replacing the bridge of ${w.version} (protocol ${w.protocol})`);
  await handOver(reach, first.socket);
  const next = await greet(deps, state, await reach.startBridge());
  if (!next) return false;
  adopt(next);
  log.info(`[ide-bridge] connected to the new bridge (pid ${next.welcome.pid}, ${next.welcome.servers.length} server(s))`);
  return true;
}

/** Tries again after a while, longer each time, and not forever. */
function createRetry(state: State, log: ConnectionDeps['log'], again: () => void) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let retries = 0;

  return {
    schedule(): void {
      if (state.stopped || timer) return;
      // A bridge that cannot start is not started forever: the next server asked for tries again.
      if (retries >= MAX_RETRIES) {
        log.error('[ide-bridge] giving up until a session asks for a server');
        retries = 0;
        return;
      }
      const delay = Math.min(30_000, 500 * 2 ** retries);
      retries++;
      timer = setTimeout(() => {
        timer = null;
        again();
      }, delay);
    },
    reset(): void {
      retries = 0;
    },
    cancel(): void {
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}

type Retry = ReturnType<typeof createRetry>;

/** Returns `adopt`, which takes a connection that answered as the one in use until it closes. */
function createAdopt(deps: ConnectionDeps, state: State, retry: Retry) {
  const { log, openings } = deps;

  function onClosed(s: net.Socket): void {
    if (s !== state.socket) return;
    state.socket = null;
    state.welcome = null;
    openings.failAll('The IDE bridge went away');
    if (state.stopped) return;
    log.error('[ide-bridge] the bridge went away; starting it again');
    retry.schedule();
  }

  /** Use this socket from now on: the servers first, then the calls that came with the welcome. */
  return function adopt({ socket, welcome, inbox }: Greeted): void {
    state.socket = socket;
    state.welcome = welcome;
    retry.reset();
    socket.once('close', () => {
      onClosed(socket);
    });
    deps.onWelcome?.(welcome.servers);
    inbox.live = true;
    for (const message of inbox.queued.splice(0)) dispatch(deps, message);
  };
}

function send(state: State, message: AppMessage): boolean {
  if (!state.socket || !state.welcome || state.socket.destroyed) return false;
  state.socket.write(line(message));
  return true;
}

function disconnect(state: State, retry: Retry): void {
  state.stopped = true;
  retry.cancel();
  const s = state.socket;
  state.socket = null;
  state.welcome = null;
  s?.end();
}

export function createConnection(deps: ConnectionDeps) {
  const { log } = deps;
  const state: State = { socket: null, welcome: null, stopped: false };
  let connecting: Promise<boolean> | null = null;
  const retry = createRetry(state, log, () => {
    void connect();
  });
  const adopt = createAdopt(deps, state, retry);

  /** Connected, or the reason it is not after trying once (then it tries again by itself). */
  function connect(): Promise<boolean> {
    if (state.socket && state.welcome) return Promise.resolve(true);
    connecting ??= connectOnce(deps, state, adopt)
      .catch((err: unknown) => {
        log.error('[ide-bridge] could not connect', err);
        return false;
      })
      .then((ok) => {
        connecting = null;
        if (!ok && !state.stopped) retry.schedule();
        return ok;
      });
    return connecting;
  }

  return {
    connect,
    send: (message: AppMessage): boolean => send(state, message),
    disconnect: (): void => {
      disconnect(state, retry);
    },
    isConnected: (): boolean => !!(state.socket && state.welcome),
    /** The servers the bridge had when this connected to it. */
    servers: (): BridgeServerInfo[] => state.welcome?.servers ?? [],
  };
}
