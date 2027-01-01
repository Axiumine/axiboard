// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session's PTY: how it is followed (app/wire-session-pty.ts), the IDE bridge (mcp-bridge.ts,
// ide-bridge-server.ts), the terminal engine that starts it, in herdr-core or node-pty, and the
// sessions herdr-core kept running (app/hc-adopt.ts). Moved from main.ts unchanged. The vm tests
// run the lines of these functions as they are (testing/), with main's values as globals.

import { spawn } from 'child_process';
import { app } from 'electron';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { saidBy } from '../../common/unknown-values';
import * as appPaths from '../app-paths';
import { encodeProjectPath } from '../encode-project-path';
import { readHead } from '../jsonl-scan';
import { DEFAULT_IDE_BASE_PORT } from '../mcp-bridge';
import { createTerminalActivity } from '../terminal-activity';
import { createHcAdopt } from './hc-adopt';
import { createSpawnSessionPty } from './open-terminal';
import { createWireSessionPty } from './wire-session-pty';
import type { SessionPtyHost } from './session-pty-types';
import type { Harness } from '../harnesses/types';
import type { HcEngine } from '../hc-engine';
import type { MainSession, SpawnPtyArgs } from '../main-types';

function bootPtyWiring(host: SessionPtyHost) {
  const { sendTerminalBusy, isOwnStatusReport, applyStatusReport, log, emit, getCachedSession, notifyRendererProjectsChanged, markBusy, markIdle } = host;
  const { progressBusyState, MAX_BUFFER_SIZE, terminalFanout, endSessionTools, closeMcpServer, detachMcpServer, activeSessions, knowledge, state } = host;
  // --- IPC: open-terminal ---
  // Follow a session's PTY (app/wire-session-pty.ts): busy/idle and notifications
  // from its OSC output, the replay buffer, the window, and its exit. For a
  // session started here and for one herdr-core kept running alike. main.ts's
  // state is read on each chunk, at the exit, and when an id is checked.
  const sessionPtyWiring = createWireSessionPty({
    data: () => ({
      sendTerminalBusy,
      isOwnStatusReport,
      applyStatusReport,
      log,
      emit,
      getCachedSession,
      notifyRendererProjectsChanged,
      markBusy,
      markIdle,
      progressBusyState,
      MAX_BUFFER_SIZE,
      terminalFanout,
    }),
    exit: () => ({ endSessionTools, closeMcpServer, detachMcpServer, appIsQuitting: state.appIsQuitting, activeSessions, emit, knowledge }),
    sessions: () => activeSessions,
  });
  function wireSessionPty(sessionId: string, session: MainSession, harness: Harness | null) {
    sessionPtyWiring.wireSessionPty(sessionId, session, harness);
  }
  return { wireSessionPty };
}

function bootIdeBridge(host: SessionPtyHost) {
  const { getSetting, dbModule, log, activeSessions, initIdeBridge } = host;
  // ── The IDE bridge (mcp-bridge.ts, ide-bridge-server.ts) ──
  // A process of its own, which holds the sessions' IDE servers, so Claude stays
  // connected while Axiboard restarts. It runs the app's own Node
  // (ELECTRON_RUN_AS_NODE), as the hooks do, detached, and ends by itself.

  /** The first port of the IDE servers (Settings › IDE Port). */
  function ideBasePort(): number {
    const port = getSetting('global')?.ideBasePort;
    return typeof port === 'number' && Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : DEFAULT_IDE_BASE_PORT;
  }

  function spawnIdeBridge(): void {
    const args = [appPaths.ideBridgeScript(), '--data-dir', dbModule.DATA_DIR, '--ide-dir', path.join(os.homedir(), '.claude', 'ide'), '--version', app.getVersion()];
    try {
      const child = spawn(process.execPath, args, { detached: true, stdio: 'ignore', windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
      child.on('error', (err) => log.error('[ide-bridge] could not start the bridge', err));
      child.unref();
    } catch (err) {
      log.error('[ide-bridge] could not start the bridge', err);
    }
  }

  function startIdeBridge(): void {
    initIdeBridge({
      dataDir: dbModule.DATA_DIR,
      version: app.getVersion(),
      spawnBridge: spawnIdeBridge,
      log: { debug: (m) => log.debug(m), info: (m) => log.info(m), warn: (m) => log.warn(m), error: (m, err) => log.error(m, err) },
      basePort: ideBasePort,
    }).catch((err: unknown) => log.error('[ide-bridge] could not connect', err));
  }

  /** A session that goes on running when Axiboard quits (in herdr-core), by its id now or at its launch. */
  function isKeptRunning(sessionId: string): boolean {
    for (const [id, session] of activeSessions) {
      if (id !== sessionId && (session as { realSessionId?: string }).realSessionId !== sessionId) continue;
      return !session.exited && !!(session.pty as { detach?: unknown } | null)?.detach;
    }
    return false;
  }
  return { startIdeBridge, isKeptRunning };
}

function bootSessionSpawner({ pty, sessionBegan, state }: SessionPtyHost) {
  // A session's PTY, in herdr-core or node-pty (app/open-terminal.ts). main.ts's
  // state is read when a session starts.
  const sessionPtySpawner = createSpawnSessionPty(() => ({ hcEngine: state.hcEngine, pty, began: sessionBegan }));
  /** A session's PTY: in herdr-core when it runs, else node-pty. `labels` let a later start find it. */
  function spawnSessionPty(...args: SpawnPtyArgs) {
    return sessionPtySpawner.spawnSessionPty(...args);
  }
  return { spawnSessionPty };
}

function bootTerminalEngine(host: SessionPtyHost, { adoptHcSessions, recordedIds }: ReturnType<typeof bootHcAdopt>) {
  const { getSetting, log, cleanPtyEnv, sessionBegan, state, locateHc, createHcEngine, hcSessionName, activeSessions, notifyRendererProjectsChanged } = host;

  /**
   * Start herdr-core unless it is turned off or missing, then pick up the
   * sessions it kept running while Axiboard was closed. Axiboard has its
   * own hc session (per data dir), started with the clean PTY environment:
   * the core keeps the environment of whoever starts it.
   */
  async function startTerminalEngine() {
    const wanted = (getSetting('global') || {}).terminalEngine !== 'inside';
    if (!wanted) {
      state.terminalEngineStatus = { engine: 'inside', reason: 'Turned off in settings' };
      return;
    }
    const found = locateHc({ userDataDir: app.getPath('userData') });
    if (!found) {
      state.terminalEngineStatus = { engine: 'inside', reason: 'herdr-core is not installed' };
      log.info('[hc] herdr-core not found; sessions run inside Axiboard');
      return;
    }
    const hcSession = hcSessionName(process.env.AXIBOARD_DATA_DIR);
    let engine: HcEngine;
    try {
      engine = await createHcEngine({ binary: found.path, env: { ...cleanPtyEnv, HC_SESSION: hcSession }, log, began: sessionBegan });
      state.hcEngine = engine;
      state.terminalEngineStatus = { engine: 'hc', version: found.version, source: found.source, path: found.path, session: hcSession };
      log.info(`[hc] sessions run in herdr-core ${found.version} (${found.source}, session ${hcSession})`);
    } catch (err) {
      state.hcEngine = null;
      state.terminalEngineStatus = { engine: 'inside', reason: `herdr-core could not start: ${saidBy(err)}` };
      log.error('[hc] could not start herdr-core; sessions run inside Axiboard', err);
      return;
    }
    await pickUpKept(engine);
  }

  async function pickUpKept(engine: HcEngine) {
    try {
      await adoptHcSessions();
      state.keptSessionIds = recordedIds(engine.mayBeRunning());
      // A list of sessions read meanwhile has only those picked up by then: it is read again.
      if (activeSessions.size) notifyRendererProjectsChanged();
    } catch (err) {
      log.error('[hc] could not list kept sessions', err);
    }
  }
  return { startTerminalEngine };
}

function bootHcAdopt(host: SessionPtyHost, wireSessionPty: ReturnType<typeof bootPtyWiring>['wireSessionPty']) {
  const { PROJECTS_DIR, DEFAULT_HARNESS, getHarness, getMeta, getCachedSession, startTerminalActivitySweep, activeSessions, opencodeTools, knowledge, log, adoptMcpServer, accountWatch, emit, state, claimSessionId } = host;
  // The sessions herdr-core kept running (app/hc-adopt.ts): each is rebuilt from
  // its labels and attached again, and Claude's ids are claimed as soon as they
  // are known. main.ts's state is read when they run.
  const hcAdopt = createHcAdopt(() => ({
    path,
    fs,
    process,
    PROJECTS_DIR,
    DEFAULT_HARNESS,
    readHead,
    encodeProjectPath,
    getHarness,
    getMeta,
    getCachedSession,
    createTerminalActivity,
    startTerminalActivitySweep,
    activeSessions,
    claimSessionId,
    wireSessionPty,
    opencodeTools,
    knowledge,
    log,
    hcEngine: state.hcEngine,
    adoptMcpServer,
    accountWatch,
    emit,
  }));
  const { claimKnownClaudeId, recordedIds, adoptHcSessions } = hcAdopt;
  return { claimKnownClaudeId, recordedIds, adoptHcSessions };
}

export function bootSessionPty(host: SessionPtyHost) {
  const wiring = bootPtyWiring(host);
  const bridge = bootIdeBridge(host);
  const adopt = bootHcAdopt(host, wiring.wireSessionPty);
  return { ...wiring, ...bridge, ...adopt, ...bootSessionSpawner(host), ...bootTerminalEngine(host, adopt) };
}
