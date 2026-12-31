// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The one list of projects and sessions of a phone (shared/src/one-list.ts): which view, and whether the projects
// without sessions are in it. Kept between runs.
import { create } from 'zustand';

import { listChoice, type ListChoice } from '@axiboard/shared/one-list';
import { loadPrefs, savePrefs } from '@/store/prefs';

const KEY = 'oneList';

export const useOneList = create<ListChoice & { choose(patch: Partial<ListChoice>): void }>((set, get) => ({
  ...listChoice(loadPrefs()[KEY]),
  choose: (patch) => {
    set(patch);
    const { view, showsEmpty } = get();
    savePrefs({ [KEY]: { view, showsEmpty } });
  },
}));
