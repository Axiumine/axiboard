// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The draft of a session's field, for the prompt improver in a window of its own (draft-link.web.ts for a computer). On a
// phone every window is this app, with the same drafts.
import { replaceDraft } from '@/dictation/dictation';
import { getDraft } from '@/sessions/drafts';

/** This window has the field, and gives its text to the window it opens. */
export function offerDraft(_id: string): void {}

export const readDraft = (id: string): Promise<string> => Promise.resolve(getDraft(id).text);

/** Puts a text in the field, in place of what it holds. */
export const putDraft = (id: string, text: string): void => replaceDraft(id, text);
