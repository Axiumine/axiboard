// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// merge-request-notes.ts — a merge request's discussions as the view draws its timeline: a comment on its own, a
// thread (replies, resolvable, on a line of the diff or not) and the events GitLab writes as system notes
// ("approved this merge request", "added 2 commits", "changed title from …").

import { bool, dig, num, rows, str, text } from '../gql-read';
import type { Node } from '../gql-read';
import { personOf } from './merge-request-shapes';
import { markdownOf } from './system-note';
import type { Person } from './merge-request-shapes';

/** One note: a comment, or a reply of a thread. */
export interface NoteView {
  id: number;
  author: Person;
  createdAt: string | null;
  updatedAt: string | null;
  edited: boolean;
  body: string;
  mine: boolean;
  resolvable: boolean;
  resolved: boolean;
}

/** Where a thread sits in the diff. */
export interface DiffPosition {
  path: string;
  oldLine: number | null;
  newLine: number | null;
}

export type TimelineItem =
  | { kind: 'note'; id: string; discussionId: string; note: NoteView }
  | { kind: 'event'; id: string; type: string; actor: Person; createdAt: string | null; body: string }
  | { kind: 'thread'; id: string; resolvable: boolean; resolved: boolean; resolvedBy: Person | null; resolvedAt: string | null; notes: NoteView[]; position: DiffPosition | null };

const starts =
  (...prefixes: string[]) =>
  (body: string): boolean =>
    prefixes.some((prefix) => body.startsWith(prefix));

/** What a system note says it is, by what its words begin with; the first row that fits wins. */
const EVENTS: [type: string, fits: (body: string) => boolean][] = [
  ['approved', starts('approved this merge request')],
  ['unapproved', starts('unapproved this merge request')],
  ['merged', starts('merged')],
  ['auto-merge', starts('enabled an automatic merge', 'enabled auto-merge', 'set to auto-merge', 'canceled the automatic merge', 'canceled auto-merge', 'aborted the automatic merge')],
  ['closed', starts('closed')],
  ['reopened', starts('reopened')],
  ['draft', starts('marked this merge request as', 'marked as a draft', 'marked as ready')],
  ['commit', (body) => /^added \d+ commits?/.test(body)],
  ['commit', starts('added 1 commit', 'force pushed', 'rebased')],
  ['assignee', starts('assigned to', 'unassigned', 'reassigned')],
  ['reviewer', starts('requested review', 'removed review request')],
  ['label', (body) => starts('added ', 'removed ')(body) && body.includes(' label')],
  ['milestone', starts('changed milestone', 'removed milestone')],
  ['title', starts('changed title')],
  ['description', starts('changed the description')],
  ['branch', starts('changed target branch', 'changed source branch', 'deleted source branch', 'restored source branch')],
  ['resolved', starts('resolved all threads', 'resolved all discussions', 'marked ')],
  ['mention', starts('mentioned in')],
];

/** The type of a system note, from its words ('other' when none fits). */
export function eventType(body: string): string {
  const lower = body.trim().toLowerCase();
  return EVENTS.find(([, fits]) => fits(lower))?.[0] ?? 'other';
}

/** Whether a note was changed after it was written: its update is more than two seconds after its creation. */
function wasEdited(note: Node): boolean {
  const created = Date.parse(str(note.created_at));
  const updated = Date.parse(str(note.updated_at));
  return Number.isFinite(created) && Number.isFinite(updated) && updated - created > 2000;
}

export function noteOf(note: Node, me: string | null, base: string): NoteView {
  const author = personOf(note.author, base);
  return {
    id: num(note.id),
    author,
    createdAt: text(note.created_at),
    updatedAt: text(note.updated_at),
    edited: wasEdited(note),
    body: str(note.body),
    mine: me !== null && author.username === me,
    resolvable: bool(note.resolvable),
    resolved: bool(note.resolved),
  };
}

const lineOf = (value: unknown): number | null => (typeof value === 'number' && value > 0 ? value : null);

/** The place of a thread in the diff, or null for a thread that is not on it. */
function positionOf(note: Node | undefined): DiffPosition | null {
  const position = dig(note, 'position');
  if (typeof position !== 'object' || position === null) return null;
  const path = str(dig(position, 'new_path')) || str(dig(position, 'old_path'));
  return path ? { path, oldLine: lineOf(dig(position, 'old_line')), newLine: lineOf(dig(position, 'new_line')) } : null;
}

function threadOf(discussion: Node, notes: Node[], me: string | null, base: string): TimelineItem {
  const views = notes.map((note) => noteOf(note, me, base));
  const resolvable = views.some((view) => view.resolvable);
  const resolved = resolvable && views.filter((view) => view.resolvable).every((view) => view.resolved);
  const last = [...notes].reverse().find((note) => bool(note.resolvable));
  return {
    kind: 'thread',
    id: str(discussion.id),
    resolvable,
    resolved,
    resolvedBy: resolved && last?.resolved_by ? personOf(last.resolved_by, base) : null,
    resolvedAt: resolved ? text(last?.resolved_at) : null,
    notes: views,
    position: positionOf(notes.at(0)),
  };
}

function itemOf(discussion: Node, me: string | null, base: string): TimelineItem | null {
  const notes = rows(discussion.notes);
  const first = notes.at(0);
  if (!first) return null;
  if (notes.length === 1 && bool(first.system)) {
    const body = markdownOf(str(first.body));
    return { kind: 'event', id: `n${num(first.id)}`, type: eventType(body), actor: personOf(first.author, base), createdAt: text(first.created_at), body };
  }
  if (bool(discussion.individual_note)) return { kind: 'note', id: `n${num(first.id)}`, discussionId: str(discussion.id), note: noteOf(first, me, base) };
  return threadOf(discussion, notes, me, base);
}

/** The discussions of a merge request as timeline items, in the order GitLab gave them. */
export function timelineOf(discussions: unknown, me: string | null, base: string): TimelineItem[] {
  return rows(discussions)
    .map((discussion) => itemOf(discussion, me, base))
    .filter((item): item is TimelineItem => item !== null);
}
