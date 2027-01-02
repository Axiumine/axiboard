// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/**
 * Merge saved settings over defaults for a project.
 *
 * Scopes apply narrowest-last: defaults, then global, then project.
 *
 * Only `undefined` — the key was never saved at that scope — falls through to
 * the next-broader value. An explicit `null` is a real, deliberate choice and
 * wins like any other value. The settings panel relies on this: it persists
 * permissionMode's "Claude Code's own setting" option as `value || null`, so `null` there
 * means "pass no --permission-mode flag", not "unset".
 *
 * Used by main.js's shared effectiveSettings helper so the settings IPC and
 * task setup resolve the same values, without needing Electron in unit tests.
 */
function resolveEffectiveSettings<T extends object>(defaults: T, global: Partial<T> = {}, project: Partial<T> = {}): T {
  const effective = { ...defaults };
  for (const key of Object.keys(defaults).filter((name): name is string & keyof T => Object.hasOwn(defaults, name))) {
    if (global[key] !== undefined) {
      effective[key] = global[key];
    }
    if (project[key] !== undefined) {
      effective[key] = project[key];
    }
  }
  return effective;
}

export { resolveEffectiveSettings };
