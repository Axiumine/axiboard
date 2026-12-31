// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions as the app starts them and lets them act: the launcher (remote-launch.ts), what
// the agents did and the review of it (app/activity-wiring.ts), the care of the database
// (app/maintenance-wiring.ts), the agent profiles (app/agents-wiring.ts) and Axiboard's tools for sessions (app/session-control-wiring.ts).
// Moved from main.ts unchanged. The vm tests run the lines of these functions as they are
// (testing/), with main's values as globals.

import { app, dialog, powerMonitor } from 'electron';
import path from 'path';
import { fieldsOf, present } from '../../common/unknown-values';
import { agentLaunches } from '../agents/agent-launch';
import * as claudeTrust from '../claude-trust';
import { listPendingDiffs } from '../mcp-bridge';
import { wireAgentAsk } from './agent-ask-wiring';
import { createActivity } from './activity-wiring';
import { createAgentPreflight } from './agent-preflight-wiring';
import { createAgents } from './agents-wiring';
import { createMaintenance } from './maintenance-wiring';
import { SessionControlWiring } from './session-control-wiring';
import { CLIS_WITH_TOOLS } from './session-tools-server';
import { attempt } from './steps';
import type { SessionHost } from './session-boot-types';

/** What is checked before an agent's session starts (app/agent-preflight-wiring.ts), for a window and for every launch. */
function agentStartCheck(host: SessionHost, agents: ReturnType<typeof createAgents>) {
  const { ipcMain, projects, claudeAccounts, effectiveSettings, getHarness, disabledHarnessIds } = host;
  const preflight = createAgentPreflight({
    ...{ ipcMain, projects, claudeAccounts, effectiveSettings },
    profile: (id) => agents.store.get(id),
    isCliEnabled: (cli) => !disabledHarnessIds().has(cli),
    codexHarness: () => getHarness('codex'),
  });
  agentLaunches.checkWith((request) => preflight.refusal(request));
  return preflight;
}

export function bootLauncher(host: SessionHost) {
  const { getHandler, effectiveSettings, activeSessions, sessionConfig, getCachedSession, notifyRendererProjectsChanged, createSessionLauncher, dbModule, projects } = host;
  const { ipcMain, sessionIndexer, transcripts, guarded, guardedEvent, emit, addSink, windowOfPage, log, appUpdates } = host;
  // Start, resume or fork a session with an id minted here, through the same open-terminal handler the window uses.
  const sessionLauncher = createSessionLauncher({
    openTerminal: (...args: unknown[]) => present(getHandler('open-terminal'), 'handler of open-terminal').fn(null, ...args),
    effectiveSettings,
    activeSessions,
    sessionConfig,
    getCachedSession,
    onLaunched: () => notifyRendererProjectsChanged('sessions'),
    resolveScheduleLaunch: (id) => activity.scheduling.resolveScheduleLaunch(id),
  });

  // What the agents did, and the review of it (app/activity-wiring.ts).
  const activity = createActivity(ipcMain, {
    db: dbModule,
    projects,
    indexer: sessionIndexer,
    launcher: sessionLauncher,
    settingsFor: effectiveSettings,
    transcripts,
    wrappers: { guarded, guardedEvent },
    emit,
    addSink,
    dialog,
    windowOf: windowOfPage,
    downloads: () => app.getPath('downloads'),
    appVersion: app.getVersion(),
  });
  // The care of the database (app/maintenance-wiring.ts).
  const maintenance = createMaintenance(ipcMain, { powerMonitor, db: dbModule, projects, activity: activity.service, wrappers: { guarded }, emit, indexer: sessionIndexer, log, isUpdating: () => appUpdates.state.phase === 'installing' });
  // The agent profiles (app/agents-wiring.ts).
  const agents = createAgents({
    ...{ ipcMain, db: dbModule, activeSessions, emit, addSink, log, notifications: host.userNotifications },
    userDataDir: app.getPath('userData'),
    isCliEnabled: (cli) => !host.disabledHarnessIds().has(cli),
    isClaudeAccount: (id) => host.claudeAccounts.has(id),
    schedulesChanged: () => notifyRendererProjectsChanged(),
  });
  const preflight = agentStartCheck(host, agents);
  return { sessionLauncher, activity, maintenance, agents, preflight };
}

/** Where the sessions' own MCP configs are (session-mcp-config.ts). */
function sessionMcpDir() {
  return path.join(app.getPath('userData'), 'session-mcp');
}

export function bootSessionTools(host: SessionHost, { sessionLauncher, activity, agents, preflight }: ReturnType<typeof bootLauncher>) {
  const { make, log, claudeAccounts, dbModule, projects, activeSessions, sessionStates, emit, addSink, getSetting, setSetting, getHarness, buildProjectsFromCache, effectiveSettings } = host;
  const { disabledHarnessIds, state, getHandler, taskManager, places, sessionNotices, sessionAlerts, isLooking, sessionWindows, userNotifications, agentSends } = host;
  const { ipcMain, createProjectWorktree, claudeConfigFiles, getCachedSession, transcripts } = host;
  const { contextOf, newOpencodeId, hideSession } = host;
  // --- Axiboard's tools for sessions (app/session-control-wiring.ts) ---
  // What a running session may do to others and see of the app. main.ts's state is read when something happens.
  const sessionTools = new SessionControlWiring({
    ...{ make, app, log, claudeAccounts, db: dbModule, projects, activeSessions, sessionStates, launcher: sessionLauncher },
    ...{ emit, addSink, getSetting, setSetting, getHarness, buildProjectsFromCache, settingsFor: effectiveSettings, mcpDir: sessionMcpDir },
    isCliEnabled: (cli) => !disabledHarnessIds().has(cli),
    ...{ agents, preflight, consult: { contextOf, newOpencodeId, hideSession, tmpDir: app.getPath('temp') } },
    sessionsReady: () => state.sessionsReady,
    keptSessionIds: () => state.keptSessionIds,
    isQuitting: () => state.appIsQuitting,
    ask: (channel, ...args) => present(getHandler(channel), `handler of ${channel}`).fn(null, ...args),
    activity: () => activity,
    taskManager,
    places,
    mainWindow: () => state.mainWindow,
    notices: () => sessionNotices.snapshot(),
    alerts: () => sessionAlerts.snapshot(),
    ipcMain,
    isLooking,
    inOwnWindow: (id) => !!sessionWindows.windowFor(id),
    hasPendingDiff: (id) => listPendingDiffs().some((diff) => diff.sessionId === id),
    notify: (id, sent) => userNotifications.send(id, sent),
    devices: agentSends,
    createWorktree: (projectId, spec) => createProjectWorktree(projectId, spec),
    claudeConfigFiles: () => claudeConfigFiles(),
    copyIncludesDecision: (...args) => claudeTrust.copyIncludesDecision(...args),
    async readMessages(sessionId, count, fold) {
      const row = getCachedSession(sessionId);
      if (!row) return []; // it has no transcript yet
      const { id } = getHarness(row.runtime);
      return transcripts.lastMessages(row, count, (entries, n) => fold(entries, n, id));
    },
  });
  const { control: sessionControl, delivery: squadDelivery, opencode: opencodeTools } = sessionTools;
  const { giveTools, endTools, endSessionTools, stoppedSessions } = sessionTools.server;
  // Ask an agent (app/agent-ask-wiring.ts).
  const writeCopy = async (id: string) => {
    const made = fieldsOf(await present(getHandler('write-handoff'), 'handler of write-handoff').fn(null, id));
    return typeof made.path === 'string' ? { path: made.path } : { error: String(made.error) };
  };
  wireAgentAsk({ ipcMain, db: dbModule, agents, activeSessions, states: () => sessionStates(activeSessions), delivery: squadDelivery, transcripts, writeCopy });
  return { sessionTools, sessionControl, squadDelivery, opencodeTools, giveTools, endTools, endSessionTools, stoppedSessions, sessionMcpDir, CLIS_WITH_TOOLS };
}

export function createStopSessions(host: SessionHost, { endSessionTools, stoppedSessions }: ReturnType<typeof bootSessionTools>) {
  const { activeSessions, stopsWithTheApp, log } = host;
  /** At the quit: the sessions that stop with the app are killed, each on its own. Those in herdr-core are left running: Axiboard only stops viewing them, and the next start finds them again. */
  function stopSessions() {
    for (const [id, session] of activeSessions) {
      if (!stopsWithTheApp(session)) continue;
      attempt(log, 'quit', `stopping ${id}`, () => session.pty.kill());
      attempt(log, 'quit', `ending the tools of ${id}`, () => endSessionTools(session)); // the app may be gone before its exit
    }
    for (const session of stoppedSessions) attempt(log, 'quit', 'ending the tools of a stopped session', () => endSessionTools(session));
  }
  return { stopSessions };
}
