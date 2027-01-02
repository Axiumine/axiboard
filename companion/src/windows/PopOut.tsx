// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useContext } from 'react';

import { HeaderButton } from '@/components/HeaderButton';
import { InWindow } from '@/windows/in-window';
import { openWindow, useCanOpenWindows } from '@/windows/open';
import { pageParams, type PageKind, type WindowSpec } from '@/windows/window-spec';

/** Opens a file's screen in a window of its own; null where there are no windows, and in one already. */
export function useFileWindow(): ((kind: PageKind, params: Record<string, string | undefined>) => void) | null {
  const canOpen = useCanOpenWindows();
  const isInWindow = useContext(InWindow);
  return canOpen && !isInWindow ? (kind, params) => void openWindow({ kind, params: pageParams(params) }) : null;
}

/** The button of a page that opens it in a window of its own. */
export function PopOutSpec({ spec }: { spec: WindowSpec }) {
  const canOpen = useCanOpenWindows();
  const isInWindow = useContext(InWindow);
  if (!canOpen || isInWindow) return null;
  return <HeaderButton icon="open-outline" accessibilityLabel="Open in a window of its own" onPress={() => void openWindow(spec)} />;
}

/** The button of a comparison that opens it in a window of its own. */
export function PopOutButton({ kind, params }: { kind: PageKind; params: Record<string, string | undefined> }) {
  const open = useFileWindow();
  return open ? <HeaderButton icon="open-outline" accessibilityLabel="Open in a window of its own" onPress={() => open(kind, params)} /> : null;
}
