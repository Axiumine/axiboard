// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { create } from 'zustand';

/** The folders the folder picker hands back to New project, until it has taken them. */
export const usePickedFolders = create<{ paths: string[]; pick: (paths: string[]) => void }>((set) => ({
  paths: [],
  pick: (paths) => set({ paths }),
}));
