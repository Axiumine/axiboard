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
import { offerAgents } from '../external/offered-agents';
import * as claudeTrust from '../claude-trust';
import { listPendingDiffs } from '../mcp-bridge';
import { isRunning } from '../remote-launch';
import { offerRestart } from '../remote-restart';
import { wireAgentAsk } from './agent-ask-wiring';
import { wireAgentQuality } from './agent-quality-wiring';
import { wireAgentLearn } from './agent-learn-wiring';
import { wireUnattended } from './unattended-wiring';
import { createActivity } from './activity-wiring';
import { createAgentPreflight } from './agent-preflight-wiring';
import { registerAgentPackages } from './agent-package-wiring';
import { createAgents } from './agents-wiring';
import { wireAgentTrials } from './agent-trials-wiring';
import { createMaintenance } from './maintenance-wiring';
import { wireChecks } from './checks-wiring';
import { SessionControlWiring } from './session-control-wiring';
import { sessionLaunches } from './session-launches';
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
  offerAgents({ agents, preflight });
  return preflight;
}

/** Start, resume or fork a session with an id minted here, through the same open-terminal handler the window uses. `late` reads what is made after it. */
function launcherOf(host: SessionHost, late: Pick<Parameters<SessionHost['createSessionLauncher']>[0], 'resolveScheduleLaunch' | 'missingCli'>) {
  const { getHandler, effectiveSettings, activeSessions, sessionConfig, getCachedSession, notifyRendererProjectsChanged, createSessionLauncher } = host;
  const launchKept = (id: string) => sessionLaunches.again(id, getCachedSession);
  const sessionLauncher = createSessionLauncher({
    ...late,
    launchKept,
    openTerminal: (...args: unknown[]) => present(getHandler('open-terminal'), 'handler of open-terminal').fn(null, ...args),
    effectiveSettings,
    activeSessions,
    sessionConfig,
    getCachedSession,
    onLaunched: () => notifyRendererProjectsChanged('sessions'),
  });
  offerRestart({
    launchKept,
    isRunning: (id) => isRunning(activeSessions, id),
    stop: async (id) => fieldsOf(await present(getHandler('stop-session'), 'handler of stop-session').fn(null, id)),
    launch: (spec, trusted) => sessionLauncher.launch(spec, trusted),
  });
  return sessionLauncher;
}

export function bootLauncher(host: SessionHost) {
  const { effectiveSettings, activeSessions, notifyRendererProjectsChanged, dbModule, projects } = host;
  const { ipcMain, sessionIndexer, transcripts, guarded, guardedEvent, emit, addSink, windowOfPage, log, appUpdates } = host;
  const sessionLauncher = launcherOf(host, {
    resolveScheduleLaunch: (id) => activity.scheduling.resolveScheduleLaunch(id),
    missingCli: (cli, projectId, projectPath) => preflight.missingCli(cli, projectId, projectPath),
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
  registerAgentPackages({
    ...{ ipcMain, agents, db: dbModule, dialog, windowOf: windowOfPage },
    isCliEnabled: (cli) => !host.disabledHarnessIds().has(cli),
    codexHarness: () => host.getHarness('codex'),
  });
  const preflight = agentStartCheck(host, agents);
  return { sessionLauncher, activity, maintenance, agents, preflight };
}

/** Where the sessions' own MCP configs are (session-mcp-config.ts). */
function sessionMcpDir() {
  return path.join(app.getPath('userData'), 'session-mcp');
}

/** The trials of the agents (app/agent-trials-wiring.ts). */
function trialsOf(host: SessionHost, agents: ReturnType<typeof createAgents>): void {
  const { ipcMain, dbModule, log, claudeAccounts, projects, contextOf, newOpencodeId, hideSession, disabledHarnessIds, userNotifications } = host;
  wireAgentTrials({
    ...{ ipcMain, agents, db: dbModule, userDataDir: app.getPath('userData'), tmpDir: app.getPath('temp'), log, claudeAccounts, projects, contextOf, newOpencodeId, hideSession },
    isCliEnabled: (cli) => !disabledHarnessIds().has(cli),
    notify: (title, body, agent) => userNotifications.send('', { kind: 'agent', title, body, agent }),
    onQuit: (stop) => app.on('will-quit', stop),
  });
}

/** Reviews, landing rules, two-agent tries and resume notes (app/agent-quality-wiring.ts). */
function qualityOf(host: SessionHost, agents: ReturnType<typeof createAgents>, fixerHost: SessionControlWiring['fixerHost']): void {
  const { ipcMain, dbModule, projects, transcripts, addSink, log, contextOf, newOpencodeId, hideSession, disabledHarnessIds } = host;
  wireAgentQuality({
    ...{ ipcMain, db: dbModule, agents, transcripts, addSink, log, host: fixerHost, planTools: () => projects.planTools() },
    consult: { contextOf, newOpencodeId, hideSession, tmpDir: app.getPath('temp') },
    isCliEnabled: (cli) => !disabledHarnessIds().has(cli),
    projectsChanged: () => host.notifyRendererProjectsChanged('sessions'),
  });
}

/** What is wired over the sessions' tools: Ask an agent, the proposals, the checks, the unattended work. */
function laterOf(host: SessionHost, { agents, sessionTools, sessionLauncher }: Pick<ReturnType<typeof bootLauncher>, 'agents' | 'sessionLauncher'> & { sessionTools: SessionControlWiring }) {
  const { dbModule, activeSessions, sessionStates, getHandler, ipcMain, transcripts, contextOf, log } = host;
  // Ask an agent (app/agent-ask-wiring.ts).
  const writeCopy = async (id: string) => {
    const made = fieldsOf(await present(getHandler('write-handoff'), 'handler of write-handoff').fn(null, id));
    return typeof made.path === 'string' ? { path: made.path } : { error: String(made.error) };
  };
  wireAgentAsk({ ipcMain, db: dbModule, agents, activeSessions, states: () => sessionStates(activeSessions), delivery: sessionTools.delivery, transcripts, writeCopy });
  wireAgentLearn(host, agents); // the proposals a model writes when the user asks (app/agent-learn-wiring.ts)
  // The checks without a model (app/checks-wiring.ts).
  wireChecks({ ipcMain, db: dbModule, agents, activeSessions, states: () => sessionStates(activeSessions), delivery: sessionTools.delivery, contextOf, log, onQuit: (stop) => app.on('will-quit', stop) });
  // The work that goes on with nobody there (app/unattended-wiring.ts).
  wireUnattended(host, { app, agents, sessionTools, launcher: sessionLauncher });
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
  trialsOf(host, agents);
  qualityOf(host, agents, sessionTools.fixerHost);
  laterOf(host, { agents, sessionTools, sessionLauncher });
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
