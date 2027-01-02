// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The settings: a setting read, patched, set or deleted, the global settings as a phone shows and
// saves them, the CLIs, Codex's models, the shell profiles and the settings in force for a folder
// (ipc/settings.ts), the one patch the panel and a paired phone save through (settings-patch.ts),
// what follows a CLI switched on or off, and the CLIs the user added (ipc/other-clis.ts). Moved from main.ts unchanged.

import { messageIn } from '../../common/unknown-values';
import { runsInServer } from '../data-lock';
import { registerOtherClis } from '../ipc/other-clis';
import { register as registerSettings } from '../ipc/settings';
import type { SettingsDeps } from '../ipc/settings';
import { createOtherClis } from '../other-clis';
import { createSettingsPatcher } from '../settings-patch';
import type { SettingsPatcherDeps } from '../settings-patch';

export interface SettingsPatcherWiring {
  getSetting: (key: string) => unknown;
  setSetting: (key: string, value: unknown) => void;
  dbModule: { withImmediateTransaction: NonNullable<SettingsPatcherDeps['withTransaction']> };
  opencodeTools: { settingsChanged: () => void };
  guardRulesChanged: () => void;
  launchableHarnessIds: () => string[];
  shellProfileIds: SettingsPatcherDeps['shellProfileIds'];
  onHarnessesChanged: () => void;
  lspManager: { stopAll: () => unknown };
  webContents: { getAllWebContents: () => { isDestroyed: () => boolean; send: (channel: string, ...args: unknown[]) => void }[] };
  emit: SettingsPatcherDeps['emit'];
  log: NonNullable<SettingsPatcherDeps['log']>;
}

/** The one patch of the settings (settings-patch.ts): the panel and a paired phone save through it. */
function createPatcher(deps: SettingsPatcherWiring) {
  const { getSetting, setSetting, dbModule, opencodeTools, guardRulesChanged, launchableHarnessIds, shellProfileIds, onHarnessesChanged, lspManager, webContents, emit, log } = deps;
  return createSettingsPatcher({
    getSetting,
    withTransaction: (fn) => dbModule.withImmediateTransaction(fn),
    // An OpenCode session follows its folder's setting at once (opencode-tools.ts).
    setSetting: (key, value) => {
      setSetting(key, value);
      opencodeTools.settingsChanged();
      if (key === 'global') guardRulesChanged();
    },
    harnessIds: launchableHarnessIds,
    launchableHarnessIds,
    shellProfileIds,
    onHarnessesChanged,
    // Off: every server stops; every window hears it (its editors let their servers go, or ask again when on).
    onLanguageServers: async (on: unknown) => {
      if (!on) await lspManager.stopAll();
      for (const target of webContents.getAllWebContents()) {
        if (!target.isDestroyed()) target.send('language-servers-changed', Boolean(on));
      }
    },
    emit,
    log,
  });
}

export interface HarnessChangeDeps {
  stopHarnessWatchers: () => void;
  startHarnessWatchers: () => void;
  restartProjectsWatcher: () => void;
  reconcileCacheFromFilesystem: () => void;
  notifyRendererProjectsChanged: () => void;
  emit: (channel: string) => void;
  log: { error: (...args: unknown[]) => void };
}

/**
 * Something was switched on or off. Watchers follow the new set, and a
 * reconcile picks up whatever a newly-enabled harness did while it was
 * being ignored — incremental, because its cached rows were kept and the
 * folder mtime gate re-reads only what actually changed.
 */
function harnessSetChangedOf({ stopHarnessWatchers, startHarnessWatchers, restartProjectsWatcher, reconcileCacheFromFilesystem, notifyRendererProjectsChanged, emit, log }: HarnessChangeDeps) {
  return function harnessSetChanged() {
    stopHarnessWatchers();
    startHarnessWatchers();
    restartProjectsWatcher();
    try {
      reconcileCacheFromFilesystem();
    } catch (err) {
      log.error('[harness-toggle]', messageIn(err));
    }
    notifyRendererProjectsChanged();
    // The status bar quota gauge only re-reads on a 5-minute timer, so
    // without this a switched-off CLI keeps its bars until the next tick.
    emit('harnesses-changed');
  };
}

export type SettingsIpcState = Pick<SettingsDeps, 'allHarnesses' | 'deleteSetting' | 'disabledHarnessIds' | 'effectiveSettings' | 'getHarness' | 'getSetting' | 'shellProfileChoices' | 'keepOneHarnessOn' | 'log' | 'projects' | 'setSetting' | 'SETTING_DEFAULTS' | 'SettingsModel'>;

export interface SettingsWiringDeps {
  ipcMain: Parameters<typeof registerSettings>[0];
  state: SettingsIpcState;
  /** Made after the handlers are registered, read when they are asked. */
  late: () => Pick<SettingsDeps, 'opencodeTools' | 'terminalEngineStatus'>;
  launchableHarnessIds: () => string[];
  harness: HarnessChangeDeps;
  patcher: Omit<SettingsPatcherWiring, 'launchableHarnessIds' | 'onHarnessesChanged'>;
}

export function createSettingsWiring({ ipcMain, state, late, launchableHarnessIds, harness, patcher }: SettingsWiringDeps) {
  const harnessSetChanged = harnessSetChangedOf(harness);
  const settingsPatcher = createPatcher({ ...patcher, launchableHarnessIds, onHarnessesChanged: harnessSetChanged });
  registerSettings(ipcMain, {
    ...state,
    harnessSetChanged,
    launchableHarnessIds,
    settingsPatcher,
    isServer: runsInServer(),
    get opencodeTools() {
      return late().opencodeTools;
    },
    get terminalEngineStatus() {
      return late().terminalEngineStatus;
    },
  });
  const otherClis = createOtherClis(patcher);
  registerOtherClis(ipcMain, { clis: otherClis, changed: () => harness.emit('other-clis-changed') });
  return { settingsPatcher, otherClis };
}
