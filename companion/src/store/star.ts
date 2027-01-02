// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import * as Linking from 'expo-linking';
import { create } from 'zustand';

import { loadPrefs, savePrefs } from '@/store/prefs';
import { SOURCE_ADDRESS } from '@axiboard/shared/update-text';
import { StarPrompt } from '@axiboard/shared/star-prompt';
import { request } from './connection';

// The box that asks for a star on GitHub, as the computer has it (the rule is in
// @axiboard/shared/star-prompt): after an hour of use of this app, the computer
// is asked whether its GitHub account starred Axiboard. The time of use and the
// X are this app's own, kept in prefs.json.

const useStar = create<{ due: boolean }>(() => ({ due: false }));

export const starPrompt = new StarPrompt({
  // An older computer, or none, does not say: it is asked again in an hour.
  ask: () => request('get-github-star'),
  show: (due) => useStar.setState({ due }),
  open: () => {
    Linking.openURL(`https://${SOURCE_ADDRESS}`).catch(() => {});
  },
  load: () => loadPrefs().star,
  save: (star) => savePrefs({ star }),
});

/** Whether the box under the projects list shows. */
export const useStarDue = (): boolean => useStar((state) => state.due);
