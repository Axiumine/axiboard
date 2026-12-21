// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where a tab's file came from (editor-tabs.tsx).

/** What a tab keeps of how it was opened (the host's own data too). */
export interface EditorTabData {
  root?: string | null;
  rel?: string | null;
  projectId?: string;
  [key: string]: unknown;
}
