// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What another app shared with Axiboard, on its way to a new session. It is kept in memory alone, shown before it
// goes, and goes only with the tap that starts the session.

import { create } from 'zustand';

import type { NativeShare } from '../../modules/axiboard-share';

/** The most bytes of a shared image that are copied: it is made smaller before it is sent. */
export const MAX_SHARED_BYTES = 32 * 1024 * 1024;
export const MAX_SHARED_CHARS = 50_000;

export type SharedContent = NativeShare & { id: string };

/** The hand-off from what received a share to the New session screen that shows it. */
export const useSharedContent = create<{ content: SharedContent | null; put(content: SharedContent | null): void }>((set) => ({
  content: null,
  put: (content) => set({ content }),
}));

/** The first message of a session: what was written, then the path of the attached image on the computer. */
export function firstMessage(prompt: string, path: string | null): string {
  return [prompt.trim(), path].filter(Boolean).join('\n\n');
}
