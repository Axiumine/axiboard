// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The one list of projects and sessions of a phone (shared/src/one-list.ts): which view, and whether the projects
// without sessions are in it. With them, whether its search looks in the titles alone. Kept between runs.
import { create } from 'zustand';

import { listChoice, type ListChoice } from '@axiboard/shared/one-list';
import { loadPrefs, savePrefs } from '@/store/prefs';

const KEY = 'oneList';

type Choice = ListChoice & { titlesOnly: boolean };

function savedChoice(saved: unknown): Choice {
  return { ...listChoice(saved), titlesOnly: typeof saved === 'object' && saved !== null && 'titlesOnly' in saved && saved.titlesOnly === true };
}

export const useOneList = create<Choice & { choose(patch: Partial<Choice>): void }>((set, get) => ({
  ...savedChoice(loadPrefs()[KEY]),
  choose: (patch) => {
    set(patch);
    const { view, showsEmpty, titlesOnly } = get();
    savePrefs({ [KEY]: { view, showsEmpty, titlesOnly } });
  },
}));
