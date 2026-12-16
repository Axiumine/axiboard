// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ReactNode } from 'react';

/** What a window of its own needs around what it shows: nothing on a phone, where it shares the app's (WindowFrame.web.tsx). */
export function WindowFrame({ children }: { title: string; children: ReactNode }) {
  return children;
}
