// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words for the room Axiboard's database takes and for deleting a project's
// old data, the same in the computer's settings and on the phone.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { times } from './activity-text';
import type { CompactResult, DatabasePart, DatabaseSpace, OldData, OldDataPart } from './maintenance-types';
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

/** How old the data to delete can be, in months; the settings offer a day of the user's own too. */
const OLD_DATA_AGES: readonly { months: number; label: string }[] = [
  { months: 1, label: '1 month' }, { months: 3, label: '3 months' }, { months: 6, label: '6 months' }, { months: 12, label: '1 year' },
];
const USUAL_AGE = 3;
/** The last days are never deleted: they are what is worked on now. */
const NEWEST_DAYS = 7;

const OLD_DATA_PARTS: readonly { part: OldDataPart; label: string; hint: string }[] = [
  { part: 'activity', label: 'Activity', hint: 'What the agents did, the tokens and the reviews of those days. They are not read again from the transcripts.' },
  { part: 'factory', label: 'Software factory', hint: 'The jobs that were merged or rejected, with their files. Their specs are no more in the history you can download.' },
  { part: 'plan', label: 'Plan archive', hint: 'The phases and the todos that went into the archive. What is active stays.' },
];

const OLD_DATA_HELP = 'Deletes what Axiboard keeps of this project from before a day you choose: the activity, the factory\'s jobs that are over and the archive of the plan. The transcripts and the sessions stay.';
const OLD_DATA_WARNING = 'This cannot be undone. The transcripts on the disk stay as they are.';

/** A day as YYYY-MM-DD, where the user is. */
function dayText(date: Date): string {
  return [String(date.getFullYear()), ...[date.getMonth() + 1, date.getDate()].map(part => String(part).padStart(2, '0'))].join('-');
}

/** The day some months before `now`; the last of a shorter month. */
function dayMonthsAgo(months: number, now: Date): string {
  const last = new Date(now.getFullYear(), now.getMonth() - months + 1, 0);
  return dayText(new Date(last.getFullYear(), last.getMonth(), Math.min(now.getDate(), last.getDate())));
}

/** The newest day that can be chosen: everything before it goes. */
function newestDay(now: Date): string {
  return dayText(new Date(now.getFullYear(), now.getMonth(), now.getDate() - NEWEST_DAYS));
}

/** What a part has: "120 actions in 3 sessions, 1 review"; nothing when it has none. */
function oldPartText(part: OldDataPart, { actions, sessions, reviews, jobs, phases, todos }: OldData): string {
  const some = (count: number, one: string): string[] => (count > 0 ? [times(count, one)] : []);
  const counts: Record<OldDataPart, string[]> = {
    activity: [...(actions > 0 ? [`${times(actions, 'action')} in ${times(sessions, 'session')}`] : []), ...some(reviews, 'review')],
    factory: some(jobs, 'job'),
    plan: [...some(phases, 'phase'), ...some(todos, 'todo')],
  };
  return counts[part].join(', ');
}

/** What was deleted, in one line. */
function deletedText(old: OldData): string {
  const parts = OLD_DATA_PARTS.map(({ part }) => oldPartText(part, old)).filter(Boolean);
  return parts.length > 0 ? `Deleted ${parts.join(', ')}.` : 'There was nothing to delete.';
}

/** The room a project takes. */
const projectSpaceText = (bytes: number): string => `About ${formatBytes(bytes)} of the database: the activity, the factory's jobs and the plan. The texts of its sessions are not counted.`;

export {
  COMPACT_HELP, OLD_DATA_AGES, OLD_DATA_HELP, OLD_DATA_PARTS, OLD_DATA_WARNING, USUAL_AGE, compactedText, dayMonthsAgo, dayText, deletedText, newestDay, oldPartText,
  projectSpaceText, spaceText,
};
