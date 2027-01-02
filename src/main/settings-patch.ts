// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// settings-patch.js — the one way a setting is saved. The settings panel and a
// paired phone both send a patch (one field, or one Editor preference); this
// checks it with the shared model, writes it, runs what a few settings need
// and tells every window and phone what changed.

import os from 'os';
import path from 'path';
import { inTurns } from './file-lookup';
import { isList } from '../common/unknown-values';
import { notHere, type Here } from './hands/tried';
import { validateFolderPatch, validateGlobalPatch } from '../../shared/src/settings-model';
import { workPatch } from '../../shared/src/settings-work';

type SettingsObject = Record<string, unknown>;
type PatchResult = { ok: true; settings: SettingsObject } | { ok: false; error: string };

/**
 * At least one CLI has to stay on, or the app has nothing to show and no way
 * to start anything. `disabled` is the set a write asks for, `before` the
 * one that was saved, `launchable` the ids that can start a session. When
 * every launchable CLI would be off, the one just switched off (not in
 * `before`) stays on, else the first launchable. Returns the ids to save.
 */
function keepOneHarnessOn(disabled: string[], before: Set<string>, launchable: string[]): string[] {
  const off = new Set(disabled);
  if (!launchable.length || !launchable.every((id) => off.has(id))) return disabled;
  const keep = launchable.find((id) => off.has(id) && !before.has(id)) || launchable[0];
  return disabled.filter((id) => id !== keep);
}

const FOLDER_PREFIX = 'project:';
const isFolderKey = (key: unknown): key is string => typeof key === 'string' && key.startsWith(FOLDER_PREFIX) && path.isAbsolute(key.slice(FOLDER_PREFIX.length));
const isObject = (value: unknown): value is SettingsObject => !!value && typeof value === 'object' && !Array.isArray(value);
/** The names a saved list of switched-off CLIs holds. */
const namesIn = (value: unknown): string[] => (isList(value) ? value.filter((id): id is string => typeof id === 'string') : []);

/** The global settings a patch makes: the saved ones with the patch over them, and the CLIs that were switched off before. */
function mergeGlobal(current: SettingsObject, checked: SettingsObject, launchable: () => string[]): { written: SettingsObject; before: Set<string> } {
  const patch = { ...checked };
  const before = new Set(namesIn(current.disabledHarnesses));
  if (patch.disabledHarnesses) patch.disabledHarnesses = keepOneHarnessOn(namesIn(patch.disabledHarnesses), before, launchable());
  if (patch.editorPrefs) patch.editorPrefs = { ...(isObject(current.editorPrefs) ? current.editorPrefs : {}), ...patch.editorPrefs };
  return { written: { ...current, ...patch }, before };
}

interface SettingsPatcherDeps {
  getSetting: (key: string) => unknown;
  setSetting: (key: string, value: SettingsObject) => unknown;
  harnessIds: () => string[];
  launchableHarnessIds: () => string[];
  shellProfileIds: () => Promise<string[]> | string[];
  onHarnessesChanged: () => unknown;
  onLanguageServers: (on: boolean) => unknown;
  emit: (channel: string, ...args: unknown[]) => unknown;
  /**
   * Runs `fn` as one transaction of the database. The saved settings are read
   * and written under it: the indexing worker saves them too, and a write it
   * commits between the two would otherwise be lost.
   */
  withTransaction: <T>(fn: () => T) => T;
  /** The computer and the program that runs; those of this process when it is left out. */
  here?: Here;
  log?: { error: (...args: unknown[]) => unknown };
}

type SaveDeps = Pick<SettingsPatcherDeps, 'setSetting' | 'harnessIds' | 'launchableHarnessIds' | 'shellProfileIds' | 'withTransaction' | 'here'>;

/**
 * Whether a Projects Folder is a full path here once ~ is expanded (as projects.ts does). The model, which the phones run
 * too, takes a Windows path everywhere: on macOS and Linux it would be a folder under wherever the app was started.
 */
function isFullPathHere(folder: string): boolean {
  const home = folder === '~' || folder.startsWith('~/') || folder.startsWith(`~${path.sep}`);
  return path.isAbsolute(home ? path.join(os.homedir(), folder.slice(2)) : folder);
}

/**
 * Checks a global patch and, when it holds, saves it over the `stored` settings. The shells, which may be waited for,
 * matter only to a patch that names one.
 */
async function saveGlobal(rawPatch: unknown, { setSetting, harnessIds, launchableHarnessIds, shellProfileIds, withTransaction, here }: SaveDeps, stored: () => SettingsObject) {
  const shells = isObject(rawPatch) && 'shellProfile' in rawPatch ? await shellProfileIds() : [];
  const checked = validateGlobalPatch(rawPatch, { harnessIds: harnessIds(), shellProfileIds: shells });
  if (!checked.ok) return checked;
  const folder = checked.patch.projectsRoot;
  if (typeof folder === 'string' && folder && !isFullPathHere(folder)) return { ok: false as const, error: 'Projects Folder must be a full path on this computer, like ~/Code' };
  const whyOff = Object.entries(notHere(here)).find(([name]) => checked.patch[name] === true);
  if (whyOff) return { ok: false as const, error: whyOff[1] };
  return withTransaction(() => {
    const current = stored();
    // Another provider for a role takes its model and effort away (settings-work.ts).
    const settled = workPatch(current, checked.patch);
    if (!settled.ok) return settled;
    const made = mergeGlobal(current, settled.patch, launchableHarnessIds);
    setSetting('global', made.written);
    return { ok: true as const, patch: settled.patch, ...made };
  });
}

/** Saves the sidebar's width beside the settings as they are by then. */
function saveWidth(width: unknown, { setSetting, withTransaction }: Pick<SettingsPatcherDeps, 'setSetting' | 'withTransaction'>, stored: () => SettingsObject): { ok: boolean; error?: string } {
  if (typeof width !== 'number' || !Number.isInteger(width) || width <= 0) return { ok: false, error: 'Not a width' };
  withTransaction(() => setSetting('global', { ...stored(), sidebarWidth: width }));
  return { ok: true };
}

interface SettingsPatcher {
  patch: (key: unknown, rawPatch: unknown) => Promise<PatchResult>;
  /** The width a window's sidebar was dragged to: no setting of the model, which no page shows and no phone changes. */
  saveSidebarWidth: (width: unknown) => { ok: boolean; error?: string };
}

/**
 * `harnessIds`, `launchableHarnessIds` and `shellProfileIds` are functions
 * (the computer's CLIs and shells are read when a patch arrives; the shells may
 * be waited for). Global patches are saved one at a time, in the order they
 * came.
 * `onHarnessesChanged` runs when the set of switched-off CLIs changed,
 * `onLanguageServers(on)` when a patch carries `languageServers`. A side
 * effect that fails is logged (`log.error`): the value is saved by then, so it
 * is still announced and reported as saved.
 */
function createSettingsPatcher({ getSetting, setSetting, harnessIds, launchableHarnessIds, shellProfileIds, onHarnessesChanged, onLanguageServers, emit, withTransaction, here = process, log = console }: SettingsPatcherDeps): SettingsPatcher {
  const stored = (key: string): SettingsObject => {
    const value = getSetting(key);
    return isObject(value) ? value : {};
  };
  async function sideEffect(name: string, run: () => unknown): Promise<void> {
    try {
      await run();
    } catch (err) {
      log.error(`[settings] ${name}`, err);
    }
  }

  // One that waits for the shells is not overtaken by one that came after it.
  const inTurn = inTurns();

  async function patchGlobal(rawPatch: unknown): Promise<PatchResult> {
    const saved = await inTurn(() => saveGlobal(rawPatch, { setSetting, harnessIds, launchableHarnessIds, shellProfileIds, withTransaction, here }, () => stored('global')));
    if (!saved.ok) return saved;
    const { written, before, patch: changes } = saved;
    const after = new Set(namesIn(written.disabledHarnesses));
    if (before.size !== after.size || [...before].some((id) => !after.has(id))) await sideEffect('CLIs', onHarnessesChanged);
    if ('languageServers' in changes) await sideEffect('language servers', () => onLanguageServers(changes.languageServers === true));
    // Read again: another patch may have been saved while an effect ran.
    const settings = stored('global');
    emit('global-settings-changed', { settings, changed: Object.keys(changes) });
    return { ok: true, settings };
  }

  function patchFolder(key: string, rawPatch: unknown): PatchResult {
    const checked = validateFolderPatch(rawPatch);
    if (!checked.ok) return checked;
    const settings = { ...stored(key) };
    for (const [name, value] of Object.entries(checked.patch)) {
      if (value === null) Reflect.deleteProperty(settings, name);
      else settings[name] = value;
    }
    setSetting(key, settings);
    return { ok: true, settings };
  }

  /** `key` is 'global' or 'project:<absolute folder>'. */
  async function patch(key: unknown, rawPatch: unknown): Promise<PatchResult> {
    if (key === 'global') return patchGlobal(rawPatch);
    if (isFolderKey(key)) return patchFolder(key, rawPatch);
    return { ok: false, error: 'Unsupported settings key' };
  }

  return { patch, saveSidebarWidth: (width) => saveWidth(width, { setSetting, withTransaction }, () => stored('global')) };
}

export { createSettingsPatcher, keepOneHarnessOn };
export type { SettingsPatcherDeps, PatchResult };
