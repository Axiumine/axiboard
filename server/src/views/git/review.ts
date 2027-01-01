// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The marks of a code review on a commit or a comparison, kept in the repository's settings as the desktop keeps them:
// which files were reviewed since it was started.
import { isList, isRecord } from '@axiboard/shared/is-record';
import { useRef, useState } from 'react';
import type { Link } from '../../link/link';
import { useLoaded, useShell } from '../../ui/hooks';
import { attempt, refused } from './failure';
import type { Marks } from './file-rows';

interface Saved {
  readonly reviewedPaths: readonly string[];
  readonly startedAt: number;
}

interface Place {
  readonly id: string;
  readonly folder: string;
  /** The commit's hash, or `from..to` for a comparison. */
  readonly key: string;
}

type Reviews = Readonly<Record<string, unknown>>;

async function reviewsOf(link: Link, { id, folder }: Place): Promise<Reviews> {
  const saved = refused(await link.request('get-git-graph-repo-config', id, folder)).config?.['codeReview'];
  return isRecord(saved) ? saved : {};
}

function savedOf(value: unknown): Saved | null {
  if (!isRecord(value)) return null;
  const { reviewedPaths, startedAt } = value;
  const paths = isList(reviewedPaths) ? reviewedPaths.filter((path): path is string => typeof path === 'string') : [];
  return { reviewedPaths: paths, startedAt: Number(startedAt) };
}

/** Writes one review, or takes it away, beside the ones that are there now. */
async function write(link: Link, place: Place, review: Saved | null): Promise<void> {
  const others = Object.entries(await reviewsOf(link, place)).filter(([key]) => key !== place.key);
  const own: [string, unknown][] = review ? [[place.key, review]] : [];
  const codeReview = Object.fromEntries([...others, ...own]);
  refused(await link.request('set-git-graph-repo-config', place.id, place.folder, { codeReview }));
}

export interface Review extends Marks {
  /** "Start Code Review", or "End Code Review" while one is under way. */
  readonly toggle: () => void;
  readonly mark: (path: string, reviewed: boolean) => void;
  /** A file that is looked at counts as reviewed. */
  readonly viewed: (path: string) => void;
}

export function useReview(id: string, folder: string, key: string): Review {
  const { link, dialogs } = useShell();
  const place = { id, folder, key };
  const loaded = useLoaded(`git-review:${id}\n${folder}\n${key}`, async (it) => savedOf((await reviewsOf(it, place))[key]));
  // What was changed here. A ref: two keys may come before the screen is drawn again.
  const changed = useRef<{ review: Saved | null } | null>(null);
  const [, redraw] = useState(0);
  const [last, setLast] = useState<string | null>(null);
  // One write after the other: each reads what the one before it left.
  const writes = useRef<Promise<unknown>>(Promise.resolve());
  /** undefined until the saved one is read. */
  const now = (): Saved | null | undefined => (changed.current ? changed.current.review : loaded.data);
  const keep = (next: Saved | null): void => {
    changed.current = { review: next };
    redraw((turn) => turn + 1);
    writes.current = writes.current.then(() => attempt(dialogs, 'Code review', () => write(link, place, next)));
  };
  const toggle = (): void => {
    const review = now();
    // Starting one over what is not read yet would empty the one saved.
    if (review === undefined) dialogs.notice('The code review is not read yet', 'error');
    else keep(review ? null : { reviewedPaths: [], startedAt: Date.now() });
  };
  const mark = (path: string, on: boolean): void => {
    const review = now();
    if (!review || review.reviewedPaths.includes(path) === on) return;
    const others = review.reviewedPaths.filter((one) => one !== path);
    keep({ ...review, reviewedPaths: on ? [...others, path] : others });
  };
  const shown = now();
  return {
    active: Boolean(shown),
    reviewed: new Set(shown?.reviewedPaths),
    last,
    toggle,
    mark,
    viewed: (path) => {
      setLast(path);
      mark(path, true);
    },
  };
}
