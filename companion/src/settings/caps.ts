// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useCapability } from '@/store/connection';

/** What the computer offers of the settings, each with tabs of its own. */
export interface SettingsCaps {
  global: boolean;
  knowledge: boolean;
  improver: boolean;
  shortcuts?: boolean;
}

export function useSettingsCaps(): SettingsCaps {
  const global = useCapability('get-global-settings');
  const knowledge = useCapability('get-knowledge-config');
  const improver = useCapability('get-prompt-improver-settings');
  const shortcuts = useCapability('get-computer-shortcuts');
  return { global, knowledge, improver, shortcuts };
}
