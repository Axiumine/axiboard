// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// The main process's startup as the vm tests run it: main.ts and the parts its startup is split
// into, read as one text, so that a cut can take the lines of any of them and run them as written,
// with what they name as globals.
const path = require('node:path');

const PARTS = ['main.ts', 'src/main/app/session-pty-boot.ts', 'src/main/app/launch-boot.ts', 'src/main/app/session-boot.ts', 'src/main/app/watch-boot.ts', 'src/main/app/lifecycle-boot.ts'];

/** The text of those files, with the types taken out. @param {typeof import('./paths')} P */
function startupCode(P) {
  return PARTS.map((part) => P.code(part)).join('\n');
}

/**
 * What the lines of those parts name and they import: the real ones. A test's context spreads this
 * first, so that its own stand-ins win, and then names itself `state`.
 * @param {typeof import('./paths')} P
 */
function startupImports(P) {
  const load = (/** @type {string} */ name) => require(P.file(name));
  /** @type {typeof import('../src/main/app/wire-session-pty')} */
  const sessionWiring = load('app/wire-session-pty');
  /** @type {typeof import('../src/main/app/open-terminal')} */
  const openTerminal = load('app/open-terminal');
  /** @type {typeof import('../src/main/app/hc-adopt')} */
  const hcAdopt = load('app/hc-adopt');
  /** @type {typeof import('../src/main/app/open-terminal-launch')} */
  const launch = load('app/open-terminal-launch');
  /** @type {typeof import('../src/main/app/activity-wiring')} */
  const activity = load('app/activity-wiring');
  /** @type {typeof import('../src/main/app/agents-wiring')} */
  const agents = load('app/agents-wiring');
  /** @type {typeof import('../src/main/app/agent-ask-wiring')} */
  const agentAsk = load('app/agent-ask-wiring');
  /** @type {typeof import('../src/main/app/agent-package-wiring')} */
  const agentPackages = load('app/agent-package-wiring');
  /** @type {typeof import('../src/main/app/agent-preflight-wiring')} */
  const agentPreflight = load('app/agent-preflight-wiring');
  /** @type {typeof import('../src/main/agents/agent-launch')} */
  const agentLaunch = load('agents/agent-launch');
  /** @type {typeof import('../src/main/external/offered-agents')} */
  const offered = load('external/offered-agents');
  /** @type {typeof import('../src/main/app/maintenance-wiring')} */
  const maintenance = load('app/maintenance-wiring');
  /** @type {typeof import('../src/main/app/session-control-wiring')} */
  const sessionControl = load('app/session-control-wiring');
  /** @type {typeof import('../src/main/app/session-tools-server')} */
  const toolsServer = load('app/session-tools-server');
  /** @type {typeof import('../src/main/app/projects-watcher')} */
  const projectsWatcher = load('app/projects-watcher');
  /** @type {typeof import('../src/main/app/pending-launch')} */
  const pendingLaunch = load('app/pending-launch');
  /** @type {typeof import('../src/main/app/restart-wiring')} */
  const restartWiring = load('app/restart-wiring');
  /** @type {typeof import('../src/main/session-transitions')} */
  const sessionTransitions = load('session-transitions');
  /** @type {typeof import('../src/main/app/start-theme')} */
  const startTheme = load('app/start-theme');
  /** @type {typeof import('../src/main/app/settings-reads')} */
  const settingsReads = load('app/settings-reads');
  /** @type {typeof import('../src/main/app/setting-defaults')} */
  const settingDefaults = load('app/setting-defaults');
  // What main.ts registers on its own lines, and hands to those registrations.
  /** @type {typeof import('../src/main/ipc/sessions')} */
  const sessionsIpc = load('ipc/sessions');
  /** @type {typeof import('../src/main/ipc/terminals')} */
  const terminalsIpc = load('ipc/terminals');
  /** @type {typeof import('../src/main/ipc/squads')} */
  const squadsIpc = load('ipc/squads');
  /** @type {typeof import('../src/main/ipc/genui')} */
  const genuiIpc = load('ipc/genui');
  /** @type {typeof import('../src/main/genui-store')} */
  const genuiStore = load('genui-store');
  /** @type {typeof import('../src/main/app/squad-start')} */
  const squadStart = load('app/squad-start');
  /** @type {typeof import('../shared/src/session-config')} */
  const sessionConfig = require(path.join(__dirname, '..', 'shared', 'src', 'session-config.ts'));
  /** @type {typeof import('../src/main/other-clis')} */
  const otherClis = load('other-clis');
  return {
    otherClis: otherClis.createOtherClis({ getSetting: () => null, setSetting() {} }),
    createWireSessionPty: sessionWiring.createWireSessionPty,
    createSpawnSessionPty: openTerminal.createSpawnSessionPty,
    registerOpenTerminal: openTerminal.register,
    createHcAdopt: hcAdopt.createHcAdopt,
    createLaunchHelpers: launch.createLaunchHelpers,
    createGuardRules: launch.createGuardRules,
    createActivity: activity.createActivity,
    createAgents: agents.createAgents,
    wireAgentAsk: agentAsk.wireAgentAsk,
    registerAgentPackages: agentPackages.registerAgentPackages,
    createAgentPreflight: agentPreflight.createAgentPreflight,
    agentLaunches: agentLaunch.agentLaunches,
    offerAgents: offered.offerAgents,
    createMaintenance: maintenance.createMaintenance,
    launchKeptWith: restartWiring.launchKeptWith,
    wireRestart: restartWiring.wireRestart,
    SessionControlWiring: sessionControl.SessionControlWiring,
    CLIS_WITH_TOOLS: toolsServer.CLIS_WITH_TOOLS,
    createProjectsWatcher: projectsWatcher.createProjectsWatcher,
    createPendingLaunch: pendingLaunch.createPendingLaunch,
    sessionTransitions,
    applyStartTheme: startTheme.applyStartTheme,
    sessionConfig,
    createSettingsReads: settingsReads.createSettingsReads,
    SETTING_DEFAULTS: settingDefaults.SETTING_DEFAULTS,
    registerSessionsIpc: sessionsIpc.register,
    registerTerminalsIpc: terminalsIpc.register,
    registerSquadsIpc: squadsIpc.register,
    registerGenuiIpc: genuiIpc.register,
    getGenUi: genuiStore.get,
    pruneGenUi: genuiStore.prune,
    registerSquadStart: squadStart.register,
    keptSessionIds: null,
    sessionControlReady: Promise.resolve(),
  };
}

/**
 * What is wired over the sessions' tools and has nothing to do with a launch, a start or a quit: nothing of it runs here, and
 * each has tests of its own (agent-*, checks-* and unattended-*).
 */
const LATER_WIRES = ['wireAgentTrials', 'wireAgentQuality', 'wireAgentAsk', 'wireAgentLearn', 'wireChecks', 'wireUnattended'];
/** What a closed question to an agent takes (agents/consult.ts): no test here asks one. */
const CONSULT_PARTS = ['contextOf', 'newOpencodeId', 'hideSession'];

/** Stand-ins that do nothing for those. @returns {Record<string, () => void>} */
const quietLaterWires = () => Object.fromEntries([...LATER_WIRES, ...CONSULT_PARTS].map((name) => [name, () => {}]));

module.exports = { startupCode, startupImports, quietLaterWires };
