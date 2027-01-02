// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { create } from 'zustand';

import { loadPrefs, savePrefs } from '@/store/prefs';

const KEY = 'needsFolded';

/** Whether what needs the user is folded to one line: on the first page of the phone and over the sidebar alike, kept between runs. */
export const useNeedsFold = create<{ isFolded: boolean; toggle: () => void }>((set, get) => ({
  isFolded: loadPrefs()[KEY] === true,
  toggle: () => {
    const isFolded = !get().isFolded;
    set({ isFolded });
    savePrefs({ [KEY]: isFolded });
  },
}));
