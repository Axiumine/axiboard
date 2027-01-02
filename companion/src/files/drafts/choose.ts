// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { FileDraft } from '@axiboard/shared/remote/dto-drafts';

import type { DeviceCopy } from './device-copy';
import { sameText } from './place';

/** What is put back in the editor of a file, and `other`, the computer's draft, when it says something else. */
export type Restored = { content: string; base: string; seen: string | null; other: FileDraft | null };
export type Choice = { restored: Restored | null; /** The computer's draft was given up here, with no computer to tell. */ giveUp: string | null };

/**
 * Which unsaved text a file opens with: the copy of this device (`copy`) and the computer's draft (`undefined`: it could
 * not be asked). The copy goes on from a draft of the computer. When that is still the draft there, the copy is the
 * newer one; when it is not, both were written since, and neither is dropped.
 */
export function chooseDraft(copy: DeviceCopy | null, draft: FileDraft | null | undefined): Choice {
  const ofComputer = draft ? { content: draft.content, base: draft.base, seen: draft.stamp, other: null } : null;
  if (!copy) return { restored: ofComputer, giveUp: null };
  const isSeen = !!draft && draft.stamp === copy.seen;
  if (copy.content === null) return isSeen ? { restored: null, giveUp: draft.stamp } : { restored: ofComputer, giveUp: null };
  const own = { content: copy.content, base: copy.base };
  if (draft === undefined) return { restored: { ...own, seen: copy.seen, other: null }, giveUp: null };
  if (!draft) return { restored: { ...own, seen: null, other: null }, giveUp: null };
  return { restored: { ...own, seen: draft.stamp, other: isSeen || sameText(draft.content, copy.content) ? null : draft }, giveUp: null };
}
