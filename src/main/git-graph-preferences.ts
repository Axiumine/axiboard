// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The user's Git Graph preferences, the same for every repository.

import { fieldsOf } from '../common/unknown-values';
import { DEFAULT_GLOBAL_PREFS } from './git-graph-defaults';
import { store } from './git-graph-state';
import type { Dict, Mutable, Validator } from './git-graph-types';
import { isBoolean, isFiniteNumber, isPlainObject, isArrayOfStrings, isEnumOf, isCustomPullRequestProviderList } from './git-graph-validators';

const GLOBAL_PREFS_KEY = 'gitGraph.preferences';

// --- Global preferences ---

function mergeOneLevel<T extends object>(base: T, patch: object): Mutable<T> {
  const out: Mutable<T> = { ...base };
  const overrides: [string, unknown][] = Object.entries(patch);
  for (const [key, value] of overrides) {
    const baseValue: unknown = Reflect.get(base, key);
    Reflect.set(out, key, isPlainObject(value) && isPlainObject(baseValue) ? { ...baseValue, ...value } : value);
  }
  return out;
}

export function getGitGraphGlobalPreferences() {
  const stored = fieldsOf(store().getSetting(GLOBAL_PREFS_KEY));
  const preferences = mergeOneLevel(DEFAULT_GLOBAL_PREFS, stored);
  if (stored.dialogDefaults) {
    preferences.dialogDefaults = mergeOneLevel(DEFAULT_GLOBAL_PREFS.dialogDefaults, fieldsOf(stored.dialogDefaults));
  }
  return { ok: true, preferences };
}

const GLOBAL_PREFS_VALIDATORS: Partial<Record<string, Validator>> = {
  dateFormat: isEnumOf('date-time', 'date-only', 'iso', 'iso-date-only', 'relative'),
  dateType: isEnumOf('author', 'commit'),
  graphStyle: isEnumOf('rounded', 'angular'),
  graphColours: isArrayOfStrings,
  columnVisibility: (v) => isPlainObject(v) && ['date', 'author', 'commit'].every((k) => v[k] === undefined || isBoolean(v[k])),
  referenceLabelAlignment: isEnumOf('normal', 'branches-left-tags-right', 'branches-on-graph-tags-right'),
  combineLocalAndRemoteBranchLabels: isBoolean,
  fetchAvatars: isBoolean,
  contextMenuActionsVisibility: isPlainObject,
  repositoryDropdownOrder: isEnumOf('fullPath', 'name', 'attachmentOrder'),
  markdownRendering: isBoolean,
  enhancedAccessibility: isBoolean,
  graphUncommittedChangesStyle: isEnumOf('openAtUncommitted', 'openAtCheckedOutCommit'),
  commitDetailsView: (v) => isPlainObject(v)
    && (v.location === undefined || isEnumOf('inline', 'docked')(v.location))
    && (v.autoCenter === undefined || isBoolean(v.autoCenter)),
  fileViewType: isEnumOf('tree', 'list'),
  compactFolders: isBoolean,
  customBranchGlobPatterns: isArrayOfStrings,
  customPullRequestProviders: isCustomPullRequestProviderList,
  customEmojiShortcodeMappings: isPlainObject,
  initialLoad: isFiniteNumber,
  loadMore: isFiniteNumber,
  loadMoreAutomatically: isBoolean,
};

/** One level down from validateGlobalPrefsPatch below — checks only that every
 * sub-key of a `dialogDefaults` patch names a real dialog (per-field value shape
 * inside each dialog's own defaults object is left to that dialog, same as
 * today; the field this closes is the "typo'd/renamed dialog name silently
 * ignored forever" gap, not a full per-field schema for all 16 dialogs). */
function validateDialogDefaultsPatch(patch: unknown): void {
  if (!isPlainObject(patch)) throw new Error("Invalid value for Git Graph preference 'dialogDefaults'");
  for (const key of Object.keys(patch)) {
    if (!(key in DEFAULT_GLOBAL_PREFS.dialogDefaults)) throw new Error(`Unknown Git Graph dialog default: '${key}'`);
  }
}

function validateGlobalPrefsPatch(patch: Dict): void {
  for (const key of Object.keys(patch)) {
    if (!(key in DEFAULT_GLOBAL_PREFS)) throw new Error(`Unknown Git Graph preference: '${key}'`);
    const value = patch[key];
    if (key === 'dialogDefaults') {
      if (value !== undefined) validateDialogDefaultsPatch(value);
      continue;
    }
    const isValid = GLOBAL_PREFS_VALIDATORS[key];
    if (value !== undefined && isValid && !isValid(value)) throw new Error(`Invalid value for Git Graph preference '${key}'`);
  }
}

/** @public Reached by name through the module that re-exports it: knip does not follow it. */
export function setGitGraphGlobalPreferences(patch: Dict = {}) {
  validateGlobalPrefsPatch(patch);
  const current = getGitGraphGlobalPreferences().preferences;
  const next = mergeOneLevel(current, patch);
  if (patch.dialogDefaults) next.dialogDefaults = mergeOneLevel(current.dialogDefaults, fieldsOf(patch.dialogDefaults));
  store().setSetting(GLOBAL_PREFS_KEY, next);
  return { ok: true, preferences: next };
}
