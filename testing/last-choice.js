// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The settings after the user chose the permissions of a session in the window (views/dialogs/last-permissions.ts), saved
// and read by the app's own code, and what the terminal of a session started over them is opened with.
const assert = require('node:assert/strict');
const srcPaths = require('./paths');

/** @type {typeof import('../src/main/app/settings-reads')} */
const { createSettingsReads } = require(srcPaths.file('src/main/app/settings-reads.ts'));
/** @type {typeof import('../src/main/settings-patch')} */
const { createSettingsPatcher } = require(srcPaths.file('settings-patch'));
/** @type {typeof import('../src/main/remote-launch')} */
const { createSessionLauncher } = require(srcPaths.file('remote-launch'));
/** @type {typeof import('../shared/src/session-config')} */
const sessionConfig = require(srcPaths.file('public/session-config'));

/** @typedef {Record<string, unknown>} Values */

const BYPASS = { permissionMode: 'bypassPermissions' };

/**
 * `choice` is what the user changed; `folder`, what the folder of the sessions has of its own.
 * @param {Values} [choice]
 * @param {{ path?: string, own?: Values }} [folder]
 */
async function lastChoice(choice = BYPASS, { path = '', own } = {}) {
  /** @type {Map<string, Values>} */
  const rows = new Map([['global', { sidebarWidth: 340 }]]);
  if (own) rows.set(`project:${path}`, own);
  const patcher = createSettingsPatcher({
    getSetting: (key) => rows.get(key) ?? null,
    setSetting: (key, value) => {
      rows.set(key, value);
    },
    withTransaction: (fn) => fn(),
    harnessIds: () => ['claude', 'codex', 'opencode'],
    launchableHarnessIds: () => ['claude', 'codex', 'opencode'],
    shellProfileIds: () => [],
    onHarnessesChanged: () => {},
    onLanguageServers: () => {},
    emit: () => {},
  });
  assert.equal((await patcher.patch('global', choice)).ok, true);
  const saved = JSON.stringify(rows.get('global'));
  const { effectiveSettings } = createSettingsReads({ getSetting: (key) => rows.get(key) ?? null, DEFAULT_HARNESS: 'claude' });

  /** @type {Values[]} */
  const opened = [];
  const launcher = createSessionLauncher({
    openTerminal: async (/** @type {unknown[]} */ ...args) => {
      opened.push(/** @type {Values} */ (args[3]));
      return { ok: true };
    },
    effectiveSettings,
    sessionConfig,
    getCachedSession: (/** @type {string} */ sessionId) => ({ sessionId, projectPath: path, runtime: 'claude' }),
    activeSessions: new Map(),
    onLaunched: () => {},
    // A task that is there, with Use folder defaults.
    resolveScheduleLaunch: (/** @type {string} */ id) => ({ schedule: { id, prompt: 'Check the build', sessionConfig: {} }, target: { projectPath: path, projectId: 'p', trackId: null }, runtime: 'claude' }),
  });
  return { rows, settingsFor: effectiveSettings, launcher, opened, isAsSaved: () => JSON.stringify(rows.get('global')) === saved };
}

module.exports = { BYPASS, lastChoice };
