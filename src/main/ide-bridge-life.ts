// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The life of the IDE bridge (ide-bridge-server.ts): it starts with the servers a former one kept, and ends when
// it has nothing left to hold.
import fs from 'node:fs';
import type { BridgeLog } from './ide-bridge-base';
import type { ControlSocket } from './ide-bridge-control';
import type { AppLink } from './ide-bridge-link';
import { BRIDGE_PROTOCOL, type BridgeInfo } from './ide-bridge-protocol';
import type { Servers } from './ide-bridge-servers';
import { removeInfo, writePrivately, type BridgeStore } from './ide-bridge-store';

export interface LifeDeps {
  dataDir: string;
  /** The files that say where the bridge is and what it kept. */
  infoFile: string;
  version: string;
  secret: string;
  idleMs: number;
  awayMs: number;
  checkEveryMs: number;
  log: BridgeLog;
  exit: (code: number) => void;
  link: AppLink;
  manage: Servers;
  store: BridgeStore;
  control: () => ControlSocket;
}

/** Returns the check that calls `end` once the bridge has nothing left to do. */
function createWatch({ manage, link, log, idleMs, awayMs }: LifeDeps, end: () => void): () => void {
  let idleSince: number | null = null;
  return function check(): void {
    const now = Date.now();
    const { servers } = manage;
    if (!servers.size && !link.isConnected()) {
      idleSince ??= now;
      if (now - idleSince >= idleMs) end();
      return;
    }
    idleSince = null;
    if (!link.isConnected() && now - link.seenAt() >= awayMs && ![...servers.values()].some((s) => s.ws)) {
      log.info('Axiboard has been away too long and no session is connected');
      end();
    }
  };
}

export function createLife(deps: LifeDeps) {
  const { dataDir, infoFile, version, secret, checkEveryMs, log, exit, link, manage, store, control } = deps;
  let timer: ReturnType<typeof setInterval> | null = null;
  let stopping = false;
  const check = createWatch(deps, () => {
    void shutdown(false);
  });

  /**
   * Listen for Axiboard and open again the servers a former bridge kept.
   * Resolves false when another bridge already runs for this data folder.
   */
  async function start(): Promise<boolean> {
    fs.mkdirSync(dataDir, { recursive: true });
    if (!(await control().listen())) return false;
    const info: BridgeInfo = { pid: process.pid, protocol: BRIDGE_PROTOCOL, version, secret };
    writePrivately(infoFile, JSON.stringify(info));
    await manage.reopen(store.read());
    link.seen();
    timer = setInterval(() => {
      if (!stopping) check();
    }, checkEveryMs);
    log.info(`started (pid ${process.pid}, ${manage.servers.size} server(s) kept)`);
    return true;
  }

  /**
   * End the bridge. With `handover` the servers' lock files and the saved
   * servers stay, for the bridge that comes next; without, all of it goes.
   */
  async function shutdown(handover: boolean): Promise<void> {
    if (stopping) return;
    stopping = true;
    if (timer) clearInterval(timer);
    for (const server of [...manage.servers.values()]) manage.close(server, { handover });
    if (!handover) store.clear();
    link.drop();
    await control().close();
    removeInfo(infoFile, secret);
    log.info(handover ? 'handed over' : 'stopped');
    exit(0);
  }

  return { start, shutdown };
}
