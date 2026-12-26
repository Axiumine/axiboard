// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// The main process's startup as the vm tests run it: main.ts and the parts its startup is split
// into, read as one text, so that a cut can take the lines of any of them and run them as written,
// with what they name as globals.
const path = require('node:path');

const PARTS = [
  'main.ts', 'src/main/app/session-pty-boot.ts', 'src/main/app/launch-boot.ts', 'src/main/app/session-boot.ts',
  'src/main/app/watch-boot.ts', 'src/main/app/lifecycle-boot.ts',
];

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
  return {
    createWireSessionPty: load('app/wire-session-pty').createWireSessionPty,
    createSpawnSessionPty: load('app/open-terminal').createSpawnSessionPty,
    registerOpenTerminal: load('app/open-terminal').register,
    createHcAdopt: load('app/hc-adopt').createHcAdopt,
    createLaunchHelpers: load('app/open-terminal-launch').createLaunchHelpers,
    createGuardRules: load('app/open-terminal-launch').createGuardRules,
    createActivity: load('app/activity-wiring').createActivity,
    createMaintenance: load('app/maintenance-wiring').createMaintenance,
    SessionControlWiring: load('app/session-control-wiring').SessionControlWiring,
    CLIS_WITH_TOOLS: load('app/session-tools-server').CLIS_WITH_TOOLS,
    createProjectsWatcher: load('app/projects-watcher').createProjectsWatcher,
    createPendingLaunch: load('app/pending-launch').createPendingLaunch,
    sessionTransitions: load('session-transitions'),
    applyStartTheme: load('app/start-theme').applyStartTheme,
    sessionConfig: require(path.join(__dirname, '..', 'shared', 'src', 'session-config.ts')),
    keptSessionIds: null,
    sessionControlReady: Promise.resolve(),
  };
}

module.exports = { startupCode, startupImports };
