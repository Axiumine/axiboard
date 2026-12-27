// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What Axiboard asks of the IDE bridge (ide-bridge-server.ts), and what happens when it comes and goes.
import type net from 'node:net';
import { isList, messageOf } from '../common/unknown-values';
import type { BridgeLog, Server } from './ide-bridge-base';
import { answer, answerAway, type CliSide } from './ide-bridge-cli';
import { isFromApp, type FromApp } from './ide-bridge-incoming';
import type { AppLink } from './ide-bridge-link';
import { BRIDGE_PROTOCOL } from './ide-bridge-protocol';
import type { Servers } from './ide-bridge-servers';

export interface AppSideDeps {
  link: AppLink;
  cli: CliSide;
  manage: Servers;
  log: BridgeLog;
  /** The app version the bridge was built with. */
  version: string;
  shutdown: (handover: boolean) => void;
}

async function onOpen({ link, manage, log }: AppSideDeps, m: Extract<FromApp, { t: 'open' }>): Promise<void> {
  const existing = manage.servers.get(m.key);
  if (existing) {
    link.send({ t: 'opened', rid: m.rid, key: m.key, port: existing.port });
    return;
  }
  try {
    const folders = isList(m.folders) ? m.folders.filter((f): f is string => typeof f === 'string') : [];
    const server = await manage.add(m.key, folders, m.basePort);
    log.info(`opened a server on port ${server.port}`);
    link.send({ t: 'opened', rid: m.rid, key: m.key, port: server.port });
  } catch (err) {
    log.error('could not open a server', err);
    link.send({ t: 'failed', rid: m.rid, error: messageOf(err) });
  }
}

function onClose({ manage, log }: AppSideDeps, server: Server | undefined): void {
  if (!server) return;
  manage.close(server, { handover: false });
  manage.save();
  log.info(`closed the server on port ${server.port}`);
}

function onAppMessage(deps: AppSideDeps, m: FromApp): void {
  switch (m.t) {
    case 'open':
      void onOpen(deps, m);
      return;
    case 'close':
      onClose(deps, deps.manage.servers.get(m.key));
      return;
    case 'reply': {
      const server = deps.manage.servers.get(m.key);
      if (server && Number.isInteger(m.callId)) answer(server, m.callId, { result: m.result, error: m.error });
      return;
    }
    case 'shutdown':
      deps.shutdown(!!m.handover);
  }
}

/** The handlers of the control socket. */
export function createAppSide(deps: AppSideDeps) {
  const { link, cli, manage, log, version } = deps;

  return {
    /** Axiboard proved itself on `socket`; `appVersion` is what it says it is. */
    welcome(socket: net.Socket, appVersion: unknown): void {
      link.take(socket);
      log.info(`Axiboard ${String(appVersion)} connected`);
      link.send({ t: 'welcome', protocol: BRIDGE_PROTOCOL, version, pid: process.pid, servers: manage.list() });
      // The diffs that wait, again: Axiboard shows them now.
      for (const server of manage.servers.values()) {
        for (const [callId, call] of server.calls) if (call.name === 'openDiff') cli.forward(server, callId, call);
      }
    },
    message(raw: unknown): void {
      [raw].filter(isFromApp).forEach((m) => {
        onAppMessage(deps, m);
      }); // one that is not a message of the app is dropped
    },
    gone(socket: net.Socket): void {
      if (!link.lost(socket)) return;
      log.info('Axiboard disconnected');
      // What it was answering it will not: a diff waits for the next one, the rest is answered here.
      for (const server of manage.servers.values()) {
        for (const [callId, call] of [...server.calls]) {
          if (call.forwarded && call.name !== 'openDiff') answerAway(server, callId, call);
        }
      }
    },
  };
}

export type AppSide = ReturnType<typeof createAppSide>;
