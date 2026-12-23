// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router } from 'expo-router';
import { create } from 'zustand';

// The interface on screen (app/genui.tsx): too long for a route's parameters.

export type ShownUi = { title: string; source: string; sessionId: string | null };

export const useGenUi = create<{ shown: ShownUi | null }>(() => ({ shown: null }));

export function openGenUi(shown: ShownUi): void {
  useGenUi.setState({ shown });
  router.push('/genui');
}
