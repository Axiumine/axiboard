// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { hasCapability, request, useConnection } from '@/store/connection';

import type { DraftLink } from './keeper';

const LINK: DraftLink = {
  read: (place) => request('get-file-draft', [place]),
  save: (place, draft) => request('save-file-draft', [place, draft]),
  drop: (place, seen) => request('drop-file-draft', [place, seen]),
};

/** The computer's drafts, or null when it is not connected or does not know them: the text is kept on this device alone then. */
export function draftLink(): DraftLink | null {
  return hasCapability(useConnection.getState().status, 'save-file-draft') ? LINK : null;
}
