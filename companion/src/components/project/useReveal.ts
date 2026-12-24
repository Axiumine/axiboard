// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useRef, type RefObject } from 'react';
import type { ScrollViewInstance, ViewInstance } from 'react-native';

import { spacing } from '@/theme';

/**
 * Scrolls a tab to one of its rows (Sought). `content` goes on the view that holds all the tab, which a row is measured
 * against: react-native-web's ScrollView knows no innerViewRef.
 */
export function useReveal(scroll: RefObject<ScrollViewInstance | null>) {
  const content = useRef<ViewInstance>(null);
  const reveal = (row: ViewInstance) => {
    if (content.current) row.measureLayout(content.current, (_x, y) => scroll.current?.scrollTo({ y: Math.max(0, y - spacing.xl), animated: false }));
  };
  return { content, reveal };
}
