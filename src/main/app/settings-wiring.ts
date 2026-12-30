// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The settings: what they say of a CLI and of a folder, a setting read, patched, set or deleted, the global settings as a phone shows and
// saves them, the CLIs, Codex's models, the shell profiles and the settings in force for a folder
// (ipc/settings.ts), the one patch the panel and a paired phone save through (settings-patch.ts),
// and what follows a CLI switched on or off. Moved from main.ts unchanged.

import { messageIn } from '../../common/unknown-values';
import { register as registerSettings } from '../ipc/settings';
import type { SettingsDeps } from '../ipc/settings';
import type { DbModule } from '../main-types';
import { resolveEffectiveSettings } from '../resolve-effective-settings';
import { createSettingsPatcher } from '../settings-patch';
import type { SettingsPatcherDeps } from '../settings-patch';
import { SETTING_DEFAULTS } from './setting-defaults';

// --- Harness enablement ---
//
// A disabled harness is not scanned, not watched, not listed as something to
// start, and its sessions are hidden. Its cached rows are deliberately KEPT:
// re-enabling then costs an incremental reconcile rather than a full re-index,
// and nothing is lost if the toggle was a mistake.

/** The CLIs that are switched off, and the settings in force for a folder, as they are saved when asked. */
export function createSettingsReads({ getSetting, DEFAULT_HARNESS }: { getSetting: DbModule['getSetting']; DEFAULT_HARNESS: string }) {
  function disabledHarnessIds() {
    const global = getSetting('global') || {};
    return new Set(global.disabledHarnesses || []);
  }
  function harnessEnabled(id: string | null | undefined) {
    return !disabledHarnessIds().has(id || DEFAULT_HARNESS);
  }
  function effectiveSettings(projectPath: string | null | undefined) {
    const global = getSetting('global') || {};
    const project = projectPath ? getSetting(`project:${projectPath}`) || {} : {};
    return resolveEffectiveSettings(SETTING_DEFAULTS, global, project);
  }
  return { disabledHarnessIds, harnessEnabled, effectiveSettings };
}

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
    get opencodeTools() {
      return late().opencodeTools;
    },
    get terminalEngineStatus() {
      return late().terminalEngineStatus;
    },
  });
  return { settingsPatcher };
}
