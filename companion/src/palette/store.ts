// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { create } from 'zustand';

import type { ProjectTab } from '@/projects/tabs';

// Whether the command palette is open, and the tabs of the project page in
// front, which it goes to by name.

export type PageTabs = { projectId?: string; tabs: readonly { key: ProjectTab; label: string }[]; select: (tab: ProjectTab) => void };

export const usePalette = create<{ open: boolean; page: PageTabs | null }>(() => ({ open: false, page: null }));

export const showPalette = (): void => usePalette.setState({ open: true });
export const hidePalette = (): void => usePalette.setState({ open: false });

/** On the project page: its tabs, while it is the screen in front. */
export function usePaletteTabs(tabs: PageTabs['tabs'], select: PageTabs['select'], projectId?: string): void {
  useFocusEffect(
    useCallback(() => {
      const page = { projectId, tabs, select };
      usePalette.setState({ page });
      return () => {
        if (usePalette.getState().page === page) usePalette.setState({ page: null });
      };
    }, [tabs, select, projectId]),
  );
}
