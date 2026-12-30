// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the settings say of a CLI and of a folder. Moved from main.ts unchanged.

import type { DbModule } from '../main-types';
import { resolveEffectiveSettings } from '../resolve-effective-settings';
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
