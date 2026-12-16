// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { PlanStorage } from '@axiboard/shared/plans-list-model';

import { loadPrefs, savePrefs } from '@/store/prefs';

/** The Plans tab's Group, Sort and Filter choices, kept in the phone's prefs under the desktop's keys. */
export const planStorage: PlanStorage = {
  getItem: (key) => {
    const value = loadPrefs()[key];
    return typeof value === 'string' ? value : null;
  },
  setItem: (key, value) => savePrefs({ [key]: value }),
};
