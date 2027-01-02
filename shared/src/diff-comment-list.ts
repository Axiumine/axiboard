// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which comments are under which lines of a diff, how a new one starts, and the list of those of a repository: in what
// order they are, which go to a session and to which one.
//
// Shared with the desktop app and Axiboard Server: no DOM, no Node.
import { anchorAt, beyondOf, place, placeIn, startOf, type CommentSide, type Place, type SideDiffs } from './diff-comment-anchor';
import type { KeptComment } from './diff-comment-store';
import type { DiffCommentSession, DiffCommentsRequest, SentDiffComment } from './diff-comments';
import type { ParsedDiff } from './git-diff-model';
import { present } from './present';

/** A diff on screen that takes comments. */
interface CommentedDiff {
  repo: string;
  path: string;
  /** What a renamed file was called. */
  from: string | undefined;
  where: CommentSide;
  parsed: ParsedDiff;
  /** The diffs of the file: a comment may have gone to the other side. */
  sides: SideDiffs;
}

/** A comment with the lines it is on now, which may not be those it was written on. */
interface PlacedComment {
  comment: KeptComment;
  at: Place;
}

interface ShownComments {
  /** Whether the file has some, on this side or on the other. */
  isAny: boolean;
  /** By the index of the last line each is on. */
  under: ReadonlyMap<number, readonly PlacedComment[]>;
  /** Those whose lines are in no diff of the file any more. */
  outdated: readonly KeptComment[];
}

/** With its new text, which is in no prompt yet. */
function added(comment: KeptComment, text: string): KeptComment {
  const next = { ...comment, text };
  delete next.draft;
  delete next.put;
  return next;
}

/** Where a comment is shown: while the other side of its file is being read, where it would be without it. */
function shownAt(comment: KeptComment, sides: SideDiffs): ReturnType<typeof placeIn> {
  const at = placeIn(comment, sides);
  const own = sides[comment.where];
  const found = at === undefined && own ? place(comment, own) : null;
  return found ? { ...found, side: comment.where } : at;
}

function placedOn(comments: readonly KeptComment[], { repo, path, where, sides }: Pick<CommentedDiff, 'repo' | 'path' | 'where' | 'sides'>): ShownComments {
  const under = new Map<number, PlacedComment[]>();
  const outdated: KeptComment[] = [];
  const here = comments.filter((one) => one.repo === repo && one.path === path && (one.where === 'branch') === (where === 'branch'));
  for (const comment of here) {
    const at = shownAt(comment, sides);
    // One being written stays in sight while the other side is read.
    if (at === null || (!at && comment.draft !== undefined)) outdated.push(comment);
    else if (at?.side === where) under.set(at.last, [...(under.get(at.last) ?? []), { comment, at }]);
  }
  return { isAny: here.length > 0, under, outdated };
}

/** A comment not written yet, on the lines between two of one hunk; `fresh` names it and says when. */
function newComment({ repo, path, from, where, parsed, sides }: CommentedDiff, first: number, last: number, fresh: Pick<KeptComment, 'id' | 'at'>): KeptComment {
  const anchor = present(anchorAt(parsed, first, last), 'lines of one hunk');
  const beyond = beyondOf({ ...anchor, where }, sides);
  return { ...fresh, repo, path, ...(from !== undefined && { from }), where, ...anchor, ...(beyond !== undefined && { beyond }), text: '', draft: '' };
}

interface Listed {
  comment: KeptComment;
  at: ReturnType<typeof placeIn>;
}

/** As in the diffs: by file, then by line, with a line taken away before the one in its place. */
function inOrder(a: Listed, b: Listed): number {
  const [one, other] = [a.at ?? a.comment, b.at ?? b.comment];
  return a.comment.path.localeCompare(b.comment.path) || startOf(one) - startOf(other) || Number(one.new !== null) - Number(other.new !== null);
}

/** The comments of a repository by file, and how many the project has on its others. */
function listOf(all: readonly KeptComment[], repo: string, sides: (path: string) => SideDiffs): { listed: Listed[]; elsewhere: number } {
  const here = all.filter((one) => one.repo === repo);
  const listed = here.map((comment) => ({ comment, at: placeIn(comment, sides(comment.path)) })).toSorted(inOrder);
  return { listed, elsewhere: all.length - here.length };
}

/** A comment as it goes: with the numbers its lines have now. Null while the diff that tells is being read. */
function sentOf({ comment, at }: Listed): SentDiffComment | null {
  if (at === undefined) return null;
  const { path, from, where, old, new: now, code, more, text } = comment;
  const lines = at ? { where: at.side, old: at.old, new: at.new } : { where, old, new: now };
  return { path, ...(from !== undefined && { from }), ...lines, code, more, text, isOutdated: !at };
}

/** What goes, or why nothing can yet. */
function requestOf(repo: string, chosen: readonly Listed[]): { request: DiffCommentsRequest | null; why: string } {
  if (!chosen.length) return { request: null, why: 'Choose at least one comment.' };
  const comments = chosen.map(sentOf).filter((one) => one !== null);
  return comments.length === chosen.length ? { request: { repo, comments }, why: '' } : { request: null, why: 'Reading the diff…' };
}

/** One that was not sent yet, which the list has chosen when it opens. */
const isNew = ({ comment: { text, put } }: Listed): boolean => text !== '' && !put;

/** One that was not added yet has no words to send; one that is being changed goes as it was. */
function unfinished(text: string, draft: string | undefined): string {
  if (draft === undefined) return '';
  return text ? 'Being changed' : 'Not added yet';
}

const STATES: Record<DiffCommentSession['state'], string> = { idle: '', working: 'working', waiting: 'waiting for you' };

function sessionName({ title, state, isHere }: DiffCommentSession): string {
  const notes = [STATES[state], isHere ? '' : 'in another folder'].filter((one) => one);
  return notes.length ? `${title} (${notes.join(', ')})` : title;
}

/** The session picked, else the one comments last went to, else the best one. */
function sessionOf(sessions: readonly DiffCommentSession[], picked: string | null, listed: readonly Listed[]): DiffCommentSession | null {
  const puts = listed.flatMap(({ comment }) => comment.put ?? []).sort((a, b) => b.at - a.at);
  const wanted = [picked, ...puts.map((one) => one.sessionId)];
  return wanted.map((id) => sessions.find((one) => one.sessionId === id)).find((one) => !!one) ?? sessions[0] ?? null;
}

export type { CommentedDiff, PlacedComment, ShownComments, Listed };

export { added, shownAt, placedOn, newComment, listOf, sentOf, requestOf, isNew, unfinished, sessionName, sessionOf };
