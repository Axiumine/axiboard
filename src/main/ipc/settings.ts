// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The settings' IPC handlers: a setting read, patched, set or deleted, the
// global settings as a phone shows and saves them, the CLIs and whether each
// is switched on, Codex's models, the shell profiles and the settings in force
// for a folder. Moved from main.js unchanged. register() is called where
// main.js registered the first of them; main.js's state is read through
// `ctx`'s getters when a window or a phone asks (its lets where the handler
// reads or sets them).

/** The two methods of Electron's ipcMain that register uses. */
interface IpcMainLike {
  handle(channel: string, listener: (...args: never[]) => unknown): unknown;
  on(channel: string, listener: (...args: never[]) => unknown): unknown;
}

import type * as ProjectsModule from '../projects';
import { fieldsOf, messageIn } from '../../common/unknown-values';
import { notHere } from '../hands/tried';
import { byCodeUnit } from '../knowledge-text';
import type { Checked } from './handler-types';

/** A CLI as these handlers list it (harnesses/). */
interface HarnessInfo {
  id: string;
  label: string;
  buildLaunchArgs?: unknown;
  readModelCatalog?(): unknown;
}

/** What set-setting is given for a key: the global settings carry the switched-off CLIs. */
type SettingValue = { disabledHarnesses?: string[]; [key: string]: unknown } | null | undefined;

export interface SettingsDeps {
  allHarnesses: () => HarnessInfo[];
  deleteSetting: Checked<(key: string) => unknown>;
  disabledHarnessIds: () => Set<string>;
  effectiveSettings(projectPath: unknown): unknown;
  getHarness(id: string): HarnessInfo | null | undefined;
  getSetting: Checked<(key: string) => unknown>;
  shellProfileChoices(settings: unknown, again?: boolean): Promise<Array<{ id: string; name: string }>>;
  harnessSetChanged: () => void;
  keepOneHarnessOn: Checked<(disabled: string[], before: Set<string> | null, launchable: string[]) => string[]>;
  launchableHarnessIds: () => string[];
  log: { error(...args: unknown[]): void; warn(...args: unknown[]): void };
  opencodeTools: { settingsChanged(): void };
  projects: Pick<typeof ProjectsModule, 'templatesRoot'>;
  setSetting: Checked<(key: string, value: unknown) => unknown>;
  SETTING_DEFAULTS: unknown;
  SettingsModel: { effectiveGlobalValues(global: unknown, defaults: unknown): unknown };
  settingsPatcher: { patch(key: string, patch: unknown): Promise<unknown>; saveSidebarWidth(width: unknown): unknown };
  terminalEngineStatus: unknown;
  /** Axiboard Server, which opens no microphone and has no screen. */
  isServer?: boolean;
}

/** What a server neither shows nor obeys: a phone hides the switch of a setting it is not given (shared/src/settings-fields.ts). */
const NOT_ON_A_SERVER: ReadonlySet<string> = new Set(['voiceDictationButton', 'voiceWriteWhileSpeaking', 'voiceShortcut', 'voiceMicrophone', 'voiceAlwaysListening', 'voiceMayUseScreen', 'agentsSeeScreen', 'axiboardUsesScreen']);

/** The global values in force, as this computer shows them. */
function shownValues({ getSetting, SettingsModel, SETTING_DEFAULTS, isServer }: Pick<SettingsDeps, 'getSetting' | 'SettingsModel' | 'SETTING_DEFAULTS' | 'isServer'>): unknown {
  const values = SettingsModel.effectiveGlobalValues(getSetting('global') || {}, SETTING_DEFAULTS);
  return isServer ? Object.fromEntries(Object.entries(fieldsOf(values)).filter(([key]) => !NOT_ON_A_SERVER.has(key))) : values;
}

/** The global settings with nothing on that is not for this computer yet, whoever writes them. */
function withoutWhatIsNotHere(value: SettingValue): SettingValue {
  const on = Object.keys(notHere()).filter((name) => value?.[name] === true);
  return on.length ? { ...value, ...Object.fromEntries(on.map((name) => [name, false])) } : value;
}

/** The settings in force. Of no folder, it is the Settings page that asks: also which switch is not for this computer yet, and why. */
function effectiveFor({ effectiveSettings }: Pick<SettingsDeps, 'effectiveSettings'>, projectPath: unknown): unknown {
  const effective = effectiveSettings(projectPath);
  return projectPath ? effective : { ...fieldsOf(effective), notHere: notHere() };
}

/** A setting changed field by field, and the global ones as a phone shows and saves them. */
function registerGlobalSettings(ipcMain: IpcMainLike, ctx: SettingsDeps): void {
  ipcMain.handle('patch-setting', async (_event: unknown, key: string, patch: unknown) => {
    const { log, settingsPatcher } = ctx;
    try {
      return await settingsPatcher.patch(key, patch);
    } catch (err) {
      log.error('[settings]', err);
      return { ok: false, error: messageIn(err) };
    }
  });

  ipcMain.handle('save-sidebar-width', (_event: unknown, width: unknown) => ctx.settingsPatcher.saveSidebarWidth(width));

  // The global settings as a phone shows them: the values in force, and the
  // options its fields need (only what a phone reads, no folder listings).
  ipcMain.handle('get-global-settings', async () => ({
    values: shownValues(ctx),
    options: {
      harnesses: ctx
        .allHarnesses()
        .filter((h) => h.buildLaunchArgs)
        .map((h) => ({ id: h.id, label: h.label, enabled: !ctx.disabledHarnessIds().has(h.id) })),
      shellProfiles: (await ctx.shellProfileChoices(ctx.getSetting('global'))).map((p) => ({ id: p.id, name: p.name })),
      terminalEngine: ctx.terminalEngineStatus,
      templatesDir: ctx.projects.templatesRoot() || null,
      allFromDevices: true as const,
    },
  }));

  ipcMain.handle('set-global-settings', async (_event: unknown, patch: unknown) => {
    const { log, settingsPatcher } = ctx;
    try {
      return await settingsPatcher.patch('global', patch);
    } catch (err) {
      log.error('[settings]', err);
      return { ok: false, error: messageIn(err) };
    }
  });
}

/** Which CLIs this machine has and which are switched on, their models, the shell profiles, the settings in force. */
function registerHarnesses(ipcMain: IpcMainLike, ctx: SettingsDeps): void {
  ipcMain.handle('get-harnesses', () => {
    const { allHarnesses, disabledHarnessIds } = ctx;
    const disabled = disabledHarnessIds();
    return allHarnesses()
      .filter((h) => h.buildLaunchArgs)
      .map((h) => ({ id: h.id, label: h.label, enabled: !disabled.has(h.id) }));
  });

  // Codex's model catalog, for model suggestions and the per-model reasoning
  // efforts in session and schedule settings.
  ipcMain.handle('get-codex-models', () => ctx.getHarness('codex')?.readModelCatalog?.() || []);

  // The list is made again here without stopping the app (wsl.exe is slow); what the app reads at once is kept from it.
  ipcMain.handle('get-shell-profiles', () => ctx.shellProfileChoices(ctx.getSetting('global'), true));

  ipcMain.handle('get-effective-settings', (_event: unknown, projectPath: unknown) => effectiveFor(ctx, projectPath));
}

export function register(ipcMain: IpcMainLike, ctx: SettingsDeps): void {
  // --- IPC: settings ---
  ipcMain.handle('get-setting', (_event: unknown, key: string) => {
    const { getSetting } = ctx;
    return getSetting(key);
  });

  registerGlobalSettings(ipcMain, ctx);

  ipcMain.handle('set-setting', (_event: unknown, key: string, value: SettingValue) => {
    const { disabledHarnessIds, harnessSetChanged, keepOneHarnessOn, launchableHarnessIds, log, opencodeTools, setSetting } = ctx;
    const beforeSet = key === 'global' ? disabledHarnessIds() : null;
    const before = beforeSet ? [...beforeSet].sort(byCodeUnit).join(',') : null;

    if (key === 'global' && Array.isArray(value?.disabledHarnesses)) {
      // The settings panel already prevents switching off every CLI: this is for any other writer.
      const kept = keepOneHarnessOn(value.disabledHarnesses, beforeSet, launchableHarnessIds());
      if (kept.length !== value.disabledHarnesses.length) {
        log.warn(`[harness-toggle] refusing to disable every CLI; keeping ${value.disabledHarnesses.find((id) => !kept.includes(id))} on`);
        value = { ...value, disabledHarnesses: kept };
      }
    }

    if (key === 'global') value = withoutWhatIsNotHere(value);
    setSetting(key, value);
    opencodeTools.settingsChanged();

    if (key === 'global' && before !== [...disabledHarnessIds()].sort(byCodeUnit).join(',')) harnessSetChanged();
    return { ok: true };
  });

  ipcMain.handle('delete-setting', (_event: unknown, key: string) => {
    const { deleteSetting, opencodeTools } = ctx;
    deleteSetting(key);
    opencodeTools.settingsChanged();
    return { ok: true };
  });

  // --- IPC: harnesses ---
  registerHarnesses(ipcMain, ctx);
}
