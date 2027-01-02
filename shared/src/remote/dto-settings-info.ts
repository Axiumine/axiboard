// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The global settings as get-global-settings answers them, with what can be
// chosen for some, and what a save answers (src/main/ipc/settings.ts). The
// values are in dto-review.ts, which gives these too.
import type { GlobalSettingsValues } from './dto-review';

/** A CLI the computer can start a session with. */
export interface HarnessOption {
  id: string;
  label: string;
  enabled: boolean;
}

export interface ShellProfileOption {
  id: string;
  name: string;
}

/** Which engine runs the computer's sessions right now (main.js, terminalEngineStatus). */
export interface TerminalEngineStatus {
  engine: 'hc' | 'inside';
  version?: string;
  /** 'bundled': the copy inside the app. */
  source?: string;
  path?: string;
  session?: string;
  /** Why sessions run inside the app. */
  reason?: string;
}

export interface GlobalSettingsInfo {
  values: GlobalSettingsValues;
  options: {
    harnesses: HarnessOption[];
    shellProfiles: ShellProfileOption[];
    terminalEngine: TerminalEngineStatus;
    /** The folder of the project templates; null when the computer has none. */
    templatesDir: string | null;
    /** A device changes every setting, also those about who sits at the computer (`where` of a field); missing from an older desktop, which refuses them. */
    allFromDevices?: true;
  };
}

/** What set-global-settings answers a saved patch: the global settings as the computer stored them (settings-patch.js). */
export interface SavedGlobalSettings {
  ok: true;
  settings: Record<string, unknown>;
}
