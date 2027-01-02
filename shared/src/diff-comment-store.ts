// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The comments on the diffs of a project, kept under one key of a storage that outlives the program: the desktop's
// localStorage, or a file of the data folder in Axiboard Server. Only this module knows how they are kept.
//
// Shared with the desktop app and Axiboard Server: no DOM, no Node.
import type { Anchor } from './diff-comment-anchor';
import { toldAgain } from './diff-comment-words';
import { COMMENTS_MAX, type DiffComment } from './diff-comments';
import { isList, isRecord } from './is-record';

interface KeptComment extends DiffComment, Anchor {
  id: string;
  repo: string;
  /** What is being written and was not added yet, over `text`, which is '' until it is the first time. */
  draft?: string;
  /** When it was written, in ms. */
  at: number;
  /** The session it was last put in the prompt of. */
  put?: { sessionId: string; title: string; at: number };
}

/** Where the comments are kept, by key. It may throw: then there is nothing, or nothing is kept. */
interface CommentsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const COMMENTS_PREFIX = 'diffComments:';
const FULL = `This project has ${COMMENTS_MAX} comments, the most it can keep. Remove some to add this one.`;
const NOT_SAVED = 'The comments are not saved on this computer, which has no room for them: they are lost when this window closes.';

const isWhole = (value: unknown): boolean => Number.isInteger(value);
const isPair = (value: unknown): boolean => isList(value) && value.length === 2 && value.every(isWhole);
const isTextOrNull = (value: unknown): boolean => value === null || typeof value === 'string';
const isRange = (value: unknown): boolean => value === null || isPair(value);
const isPairOrNone = (value: unknown): boolean => value === undefined || isPair(value);
const isWholeOrNone = (value: unknown): boolean => value === undefined || isWhole(value);
const isTextOrNone = (value: unknown): boolean => value === undefined || typeof value === 'string';
const holdsTexts = (value: Readonly<Record<string, unknown>>, names: readonly string[]): boolean => names.every((name) => typeof value[name] === 'string');

function isPlaced({ where, old, new: now, before, after, more }: Readonly<Record<string, unknown>>): boolean {
  return (where === 'unstaged' || where === 'staged' || where === 'branch') && isRange(old) && isRange(now) && (old !== null || now !== null) && isTextOrNull(before) && isTextOrNull(after) && isWhole(more);
}

const isTexts = (value: unknown): boolean => isList(value) && value.every((one) => typeof one === 'string');

/** What named the place; none in a comment kept by a version that did not read it. */
const isNaming = (value: unknown): boolean => value === undefined || (isRecord(value) && isTexts(value['names']) && isTexts(value['moved']) && typeof value['isReached'] === 'boolean');

function isProof(value: unknown): boolean {
  if (value === undefined) return true;
  if (!isRecord(value) || !holdsTexts(value, ['base', 'file']) || !isWhole(value['at'])) return false;
  const { up, down, within, hasAdded, isAtAlone, isSole } = value;
  return [up, down, within].every(isTexts) && [hasAdded, isAtAlone, isSole].every((one) => typeof one === 'boolean') && isNaming(value['head']);
}

const isPut = (value: unknown): boolean => value === undefined || (isRecord(value) && holdsTexts(value, ['sessionId', 'title']) && typeof value['at'] === 'number');

function isComment(value: unknown): value is KeptComment {
  if (!isRecord(value) || !holdsTexts(value, ['id', 'repo', 'path', 'code', 'text']) || !isPlaced(value)) return false;
  const { at, from, draft, put, nth, beyond, proof } = value;
  return typeof at === 'number' && isTextOrNone(from) && isTextOrNone(draft) && isPairOrNone(nth) && isWholeOrNone(beyond) && isProof(proof) && isPut(put);
}

/** What is kept: the comments, and what this version does not know, as a later one may have written it. */
interface Kept {
  comments: readonly KeptComment[];
  others: readonly unknown[];
}

function read(storage: CommentsStorage, key: string): Kept {
  try {
    const value: unknown = JSON.parse(storage.getItem(key) ?? '[]');
    if (isList(value)) return { comments: value.filter(isComment), others: value.filter((one) => !isComment(one)) };
  } catch {
    // Written by no one who knows how, or a window that may keep nothing: there are none.
  }
  return { comments: [], others: [] };
}

function write(storage: CommentsStorage, key: string, { comments, others }: Kept): boolean {
  try {
    const all = [...comments, ...others];
    if (all.length) storage.setItem(key, JSON.stringify(all));
    else storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

class CommentsStore {
  private comments: readonly KeptComment[];
  private others: readonly unknown[];
  private opened: KeptComment | null = null;
  private isSaved = true;
  private isRefused = false;
  private note = { repo: '', text: '' };
  private readonly listeners = new Set<() => void>();
  private readonly key: string;
  private readonly storage: CommentsStorage;

  constructor(projectId: string, storage: CommentsStorage) {
    this.key = COMMENTS_PREFIX + projectId;
    this.storage = storage;
    ({ comments: this.comments, others: this.others } = read(storage, this.key));
  }

  /** The same list until something changes. */
  list = (): readonly KeptComment[] => this.comments;

  /** Those of a repository that were added, and not only begun. */
  addedIn = (repo: string): number => this.comments.filter((one) => one.repo === repo && one.text).length;

  /** The one being written that is not in the list: nothing was written in it yet, or there was no room for it. */
  loose = (): KeptComment | null => this.opened;

  /** What to tell the user of the keeping; '' when all is kept. */
  problem = (): string => {
    if (this.isRefused) return FULL;
    return this.isSaved ? '' : NOT_SAVED;
  };

  /** What was done last in a repository, for who does not see it; '' once something else is begun, so that the same words are news again. */
  told = (repo: string): string => (this.note.repo === repo ? this.note.text : '');

  tellDone(repo: string, text: string): void {
    this.note = { repo, text: toldAgain(this.told(repo), text) };
    this.tell();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Opens a comment to write, in place of one in which nothing was written. Kept here, as the view may be drawn again. */
  open(comment: KeptComment): void {
    this.opened = comment;
    this.note = { repo: '', text: '' };
    this.tell();
  }

  /** Adds a comment, or changes it; false when there are too many to add one: what was being written, `shown`, stays. */
  save(comment: KeptComment, shown = comment): boolean {
    const known = this.latest();
    const isKnown = known.some((one) => one.id === comment.id);
    this.isRefused = !isKnown && known.length >= COMMENTS_MAX;
    if (this.isRefused) {
      this.open(shown);
      return false;
    }
    this.leave(comment.id);
    this.keep(isKnown ? known.map((one) => (one.id === comment.id ? comment : one)) : [...known, comment]);
    return true;
  }

  /** Says in which prompt a comment is, if it is still there. */
  mark(id: string, put: NonNullable<KeptComment['put']>): void {
    this.keep(this.latest().map((one) => (one.id === id ? { ...one, put } : one)));
  }

  remove(id: string): void {
    this.isRefused = false;
    this.leave(id);
    this.keep(this.latest().filter((one) => one.id !== id));
  }

  /** Another window changed what is kept under `key`, or all of it (null). */
  onStorage(key: string | null): void {
    if (key !== null && key !== this.key) return;
    this.comments = this.latest();
    this.tell();
  }

  private leave(id: string): void {
    if (this.opened?.id === id) this.opened = null;
  }

  /** What is on the disk now, which another window may have written; what this one could not write, while it cannot. */
  private latest(): readonly KeptComment[] {
    if (!this.isSaved) return this.comments;
    const { comments, others } = read(this.storage, this.key);
    this.others = others;
    return comments;
  }

  private keep(comments: readonly KeptComment[]): void {
    this.comments = comments;
    this.isSaved = write(this.storage, this.key, { comments, others: this.others });
    this.tell();
  }

  private tell(): void {
    for (const listener of [...this.listeners]) listener();
  }
}

/**
 * The keys, of those kept, of the projects that are no more; null when that cannot be told, or there is nothing to tell.
 * `projectId` is on screen: a list without it is not one of all, and `projects` is not asked with no other key.
 */
async function goneComments(keys: readonly string[], projectId: string, projects: () => Promise<readonly { id: string }[] | null>): Promise<string[] | null> {
  const others = keys.filter((key) => key.startsWith(COMMENTS_PREFIX) && key !== COMMENTS_PREFIX + projectId);
  if (!others.length) return null;
  const known = await projects().catch(() => null);
  if (!known?.some((one) => one.id === projectId)) return null;
  return others.filter((key) => !known.some((one) => COMMENTS_PREFIX + one.id === key));
}

export type { KeptComment, CommentsStorage };

export { CommentsStore, COMMENTS_PREFIX, goneComments };
