// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words for the room Axiboard's database takes, the same in the computer's
// settings and on the phone.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { CompactResult, DatabasePart, DatabaseSpace } from './maintenance-types';
import { formatBytes } from './usage-chart';

const PART_LABELS: Readonly<Record<DatabasePart, string>> = {
  search: 'search index', sessions: 'sessions', activity: 'activity', plans: 'plans', factory: 'software factory', other: 'the rest',
};

/** A part smaller than this is said with the rest. */
const SMALL_BYTES = 1024 * 1024;

const COMPACT_HELP = 'What is deleted leaves empty room in the file, for new data. Compacting gives it back to the disk: it takes a few seconds, in which Axiboard may not answer. When Axiboard quits it does it by itself, if a fifth of the file and at least 50 MB are empty.';

/** What fills the database: "search index 142 MB, sessions 37 MB, the rest 5 MB". */
function partsText({ parts }: Pick<DatabaseSpace, 'parts'>): string {
  const large = parts.filter(({ part, bytes }) => part !== 'other' && bytes >= SMALL_BYTES);
  const rest = parts.reduce((sum, { bytes }) => sum + bytes, 0) - large.reduce((sum, { bytes }) => sum + bytes, 0);
  return [...large, ...(rest > 0 ? [{ part: 'other' as const, bytes: rest }] : [])].map(({ part, bytes }) => `${PART_LABELS[part]} ${formatBytes(bytes)}`).join(', ');
}

/** The size of the file, what of it is empty, and what fills it. The search index has more to give back than is known before it is compacted. */
function spaceText({ bytes, freeBytes, parts }: DatabaseSpace): string {
  const size = freeBytes >= SMALL_BYTES ? `${formatBytes(bytes)}, at least ${formatBytes(freeBytes)} of it empty` : formatBytes(bytes);
  return parts.some(({ part, bytes: taken }) => part !== 'other' && taken >= SMALL_BYTES) ? `${size}: ${partsText({ parts })}.` : `${size}.`;
}

function compactedText({ before, after }: CompactResult): string {
  return `It took ${formatBytes(before)}, now ${formatBytes(after)}.`;
}

export { COMPACT_HELP, compactedText, spaceText };
