// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The IDE bridge: a process of its own (ide-bridge.ts) that holds the IDE
// servers of the Claude sessions, so they stay connected while Axiboard quits
// and starts again. One bridge per data folder.
//
// For each session it listens on a port of 127.0.0.1 (from the base port of
// the settings, the first one free) and writes ~/.claude/ide/<port>.lock with
// a token of its own: Claude reads the port from CLAUDE_CODE_SSE_PORT and the
// token from that file. Claude only reconnects to a server that is back within
// about ten seconds, so the server must not go away with Axiboard.
//
// It answers the MCP handshake (initialize, tools/list) itself and passes the
// tool calls to Axiboard (mcp-bridge.ts), which shows the diffs and the files.
// While Axiboard is away, a diff waits and is passed again when it comes back;
// closing a diff tab closes those waiting, a file opened is let go, and there
// are no diagnostics.
//
// It keeps its servers in a file (0600), with their tokens, so another bridge
// opens them again on the same ports: after a crash, or when Axiboard brings a
// newer bridge (shutdown with a handover keeps the ports' lock files). It ends
// by itself when it has no server and nobody connected.
//
// Nothing of a token, a diff or a file is ever logged.
import crypto from 'node:crypto';
import { createAppSide } from './ide-bridge-app';
import { MCP_TOOLS } from './ide-bridge-base';
import type { BridgeLog } from './ide-bridge-base';
import { createCliSide } from './ide-bridge-cli';
import { createControlSocket } from './ide-bridge-control';
import { createLife } from './ide-bridge-life';
import { createAppLink } from './ide-bridge-link';
import { bridgeFiles, controlAddress } from './ide-bridge-protocol';
import { createServers } from './ide-bridge-servers';
import { createStore } from './ide-bridge-store';

/** @public The tests read these from here, by a path knip does not follow. */
export { MCP_TOOLS };

export interface BridgeOptions {
  dataDir: string;
  /** Where Claude looks for IDE lock files (~/.claude/ide). */
  ideDir: string;
  /** The app version it was built with: Axiboard replaces a bridge of another. */
  version: string;
  log: BridgeLog;
  /** The bridge is done: end the process. */
  exit(code: number): void;
  platform?: string;
  /** No server and nobody connected: end after this long. */
  idleMs?: number;
  /** Axiboard away and no CLI connected: close everything after this long. */
  awayMs?: number;
  checkEveryMs?: number;
  helloTimeoutMs?: number;
}

/** What the options leave out. */
function withDefaults(opts: BridgeOptions) {
  return {
    platform: opts.platform ?? process.platform,
    idleMs: opts.idleMs ?? 60_000,
    awayMs: opts.awayMs ?? 2 * 60 * 60_000,
    checkEveryMs: opts.checkEveryMs ?? 15_000,
    helloTimeoutMs: opts.helloTimeoutMs ?? 5_000,
  };
}

export function createIdeBridge(opts: BridgeOptions) {
  const { dataDir, ideDir, version, log } = opts;
  const { platform, idleMs, awayMs, checkEveryMs, helloTimeoutMs } = withDefaults(opts);
  const files = bridgeFiles(dataDir);
  const address = controlAddress(dataDir, platform);
  const secret = crypto.randomBytes(32).toString('hex');

  const link = createAppLink();
  const cli = createCliSide(link, log);
  const store = createStore(files.state, ideDir);
  const manage = createServers({ cli, store, log });
  const life = createLife({
    dataDir,
    infoFile: files.info,
    version,
    secret,
    idleMs,
    awayMs,
    checkEveryMs,
    log,
    link,
    manage,
    store,
    exit: (code) => {
      opts.exit(code);
    },
    control: () => control,
  });
  const app = createAppSide({
    link,
    cli,
    manage,
    log,
    version,
    shutdown: (handover) => {
      void life.shutdown(handover);
    },
  });
  const control = createControlSocket({ address, platform, secret, helloTimeoutMs }, app);

  return {
    start: life.start,
    shutdown: life.shutdown,
    address,
    /** For the tests: the servers open now. */
    servers: manage.list,
  };
}
