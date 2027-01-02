// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The comments on the diffs of a project, kept on the disk of this computer (localStorage), so that they outlive the
// window and the app, and shown alike in every window. Only this module knows where they are kept.
import { COMMENTS_MAX, type DiffComment } from '../../../common/diff-comments';
import { holdsTexts, isList, isRecord, isWhole } from '../../../common/unknown-values';
import type { Anchor } from './anchor';

export interface KeptComment extends DiffComment, Anchor {
  id: string;
  repo: string;
  /** What is being written and was not added yet, over `text`, which is '' until it is the first time. */
  draft?: string;
  /** When it was written, in ms. */
  at: number;
  /** The session it was last put in the prompt of. */
  put?: { sessionId: string; title: string; at: number };
}

const PREFIX = 'diffComments:';
const FULL = `This project has ${COMMENTS_MAX} comments, the most it can keep. Remove some to add this one.`;
const NOT_SAVED = 'The comments are not saved on this computer, which has no room for them: they are lost when this window closes.';

const isRange = (value: unknown): boolean => value === null || (isList(value) && value.length === 2 && value.every(isWhole));
const isTextOrNull = (value: unknown): boolean => value === null || typeof value === 'string';
const isTextOrNone = (value: unknown): boolean => value === undefined || typeof value === 'string';

function isPlaced({ where, old, new: now, before, after, more }: Record<string, unknown>): boolean {
  return (where === 'unstaged' || where === 'staged') && isRange(old) && isRange(now) && (old !== null || now !== null) && isTextOrNull(before) && isTextOrNull(after) && isWhole(more);
}

const isPut = (value: unknown): boolean => value === undefined || (isRecord(value) && holdsTexts(value, ['sessionId', 'title']) && typeof value.at === 'number');

function isComment(value: unknown): value is KeptComment {
  if (!isRecord(value) || !holdsTexts(value, ['id', 'repo', 'path', 'code', 'text']) || !isPlaced(value)) return false;
  const { at, from, draft, put } = value;
  return typeof at === 'number' && isTextOrNone(from) && isTextOrNone(draft) && isPut(put);
}

function read(key: string): KeptComment[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    return isList(value) ? value.filter(isComment) : [];
  } catch {
    // Written by no one who knows how, or a window that may keep nothing: there are none.
    return [];
  }
}

function write(key: string, comments: readonly KeptComment[]): boolean {
  try {
    if (comments.length) localStorage.setItem(key, JSON.stringify(comments));
    else localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export class CommentsStore {
  private comments: readonly KeptComment[];
  private opened: KeptComment | null = null;
  private isSaved = true;
  private isRefused = false;
  private readonly listeners = new Set<() => void>();
  private readonly key: string;

  constructor(projectId: string) {
    this.key = PREFIX + projectId;
    this.comments = read(this.key);
  }

  /** The same list until something changes. */
  list = (): readonly KeptComment[] => this.comments;

  /** The one being written that is not in the list: nothing was written in it yet, or there was no room for it. */
  loose = (): KeptComment | null => this.opened;

  /** What to tell the user of the keeping; '' when all is kept. */
  problem = (): string => {
    if (this.isRefused) return FULL;
    return this.isSaved ? '' : NOT_SAVED;
  };

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Opens a comment to write, in place of one in which nothing was written. Kept here, as the view may be drawn again. */
  open(comment: KeptComment): void {
    this.opened = comment;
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
    return this.isSaved ? read(this.key) : this.comments;
  }

  private keep(comments: readonly KeptComment[]): void {
    this.comments = comments;
    this.isSaved = write(this.key, comments);
    this.tell();
  }

  private tell(): void {
    for (const listener of [...this.listeners]) listener();
  }
}

const stores = new Map<string, CommentsStore>();

const onStorage = ({ key }: StorageEvent): void => {
  for (const store of stores.values()) store.onStorage(key);
};

/** The comments of a project: one store for all the views of a window. */
export function commentsStore(projectId: string): CommentsStore {
  let store = stores.get(projectId);
  if (!store) {
    store = new CommentsStore(projectId);
    stores.set(projectId, store);
    // Adding it again changes nothing: it is one and the same function.
    window.addEventListener('storage', onStorage);
  }
  return store;
}

/** Once a window: the projects are not read at every view that opens. */
let isTidy = false;

/** For tests: as in a window just opened. */
export function resetStores(): void {
  stores.clear();
  isTidy = false;
}

/** Takes away the comments of the projects that are no more. `projectId` is on screen: a list without it is not one of all. */
export async function forgetGoneProjects(projectId: string, projects: () => Promise<readonly { id: string }[] | null>): Promise<void> {
  if (isTidy) return;
  const others = Object.keys(localStorage).filter((key) => key.startsWith(PREFIX) && key !== PREFIX + projectId);
  if (!others.length) return;
  const known = await projects().catch(() => null);
  if (!known?.some((one) => one.id === projectId)) return;
  isTidy = true;
  for (const key of others) if (!known.some((one) => PREFIX + one.id === key)) localStorage.removeItem(key);
}
