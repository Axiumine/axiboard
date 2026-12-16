// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { create } from 'zustand';

import type { UserNotification } from '@axiboard/shared/notifications-model';
import type { SendTo } from '@axiboard/shared/send-model';

import type { UploadItem } from '@/files/upload';

// The dialogs of the notification center (components/notifications/
// NotificationDialogs.tsx): Send, or something another device sent. What is
// written in Send is kept here, apart from the dialog: it closes while the files
// go up, and opens again as it was when they did not arrive.

export type Draft = { to: SendTo; text: string; files: UploadItem[] };

export const EMPTY: Draft = { to: 'all', text: '', files: [] };

/** `problem` is why what is written was not sent. */
type CenterDialog = { kind: 'send'; problem?: string } | { kind: 'sent'; item: UserNotification };

type CenterDialogs = {
  shown: CenterDialog | null;
  draft: Draft;
  openSend(problem?: string): void;
  openSent(item: UserNotification): void;
  close(): void;
  change(draft: Partial<Draft>): void;
  /** One already there is not added again. */
  addFiles(files: UploadItem[]): void;
  /** Forgets what was written. */
  clear(): void;
};

export const useCenterDialogs = create<CenterDialogs>((set) => ({
  shown: null,
  draft: EMPTY,
  openSend: (problem) => set({ shown: { kind: 'send', problem } }),
  openSent: (item) => set({ shown: { kind: 'sent', item } }),
  close: () => set({ shown: null }),
  change: (draft) => set((s) => ({ draft: { ...s.draft, ...draft } })),
  addFiles: (files) => set((s) => ({ draft: { ...s.draft, files: [...s.draft.files, ...files.filter((file) => !s.draft.files.some((one) => one.uri === file.uri))] } })),
  clear: () => set({ draft: EMPTY }),
}));
