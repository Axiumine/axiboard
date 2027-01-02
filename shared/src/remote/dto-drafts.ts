// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The text an editor holds and has not saved to its file (src/main/remote-drafts.ts): the same copy the editors of the
// computer keep, so that what is typed on one is found on the others.

import type { Place } from './dto-files';

/** The file a draft is of: one of a project's folders, or one the Files page lists by its path. */
export type DraftPlace = Place | { listed: string };

/** `base` is the file's text the edits began from, `stamp` names this draft as it is now: another one each time it is written. */
export type FileDraft = { content: string; base: string; stamp: string };

/** get-file-draft: `id` names the file in file-draft-changed; `draft` is null when nothing of it is unsaved. */
export type FileDraftAnswer = { ok: true; id: string; draft: FileDraft | null } | { ok: false; error: string; code?: string };

/**
 * save-file-draft and drop-file-draft: `stamp` is the draft's now, null with none. CHANGED: another editor wrote it since the
 * `seen` of the one who asks, and nothing was done.
 */
export type FileDraftKept = { ok: true; stamp: string | null } | { ok: false; error: string; code?: 'CHANGED' };

/** A draft of list-file-drafts: `exists` false for a file that is gone, or that does not answer (`unreachable`). */
export type ListedDraft = { id: string; place: DraftPlace; filename: string; displayPath: string; updatedAt: string | null; exists: boolean; unreachable?: boolean };
