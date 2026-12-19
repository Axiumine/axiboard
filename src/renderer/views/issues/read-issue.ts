// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How an issue page is read, the same way for GitHub and GitLab: the page is marked as being read, and what the read
// gives is put into the page's detail (the error, the issue's head and the notes of the timeline). What differs (how
// the next page is asked for) stays with each view.

/** What a view keeps of an issue's page. */
interface ReadDetail<Head, Item> {
  head: Head | null;
  items: Item[];
  error: string | null;
}

/** What a view keeps while it reads an issue's page. */
interface ReadingDetail<Head, Item> extends ReadDetail<Head, Item> {
  request: number;
  loading: boolean;
  loadingMore: boolean;
}

/** What main answers to the read of an issue's page. */
interface ReadAnswer<Head, Timeline> {
  ok?: boolean;
  error?: string;
  issue?: Head;
  timeline?: Timeline;
}

/**
 * Put the issue and the notes of `answer` into `detail`: after the first page of notes (or the next one, when `more`).
 * @returns the timeline that was read, or null when the read failed and `detail` says why
 */
export function takeIssueRead<Head, Item, Timeline extends { items: Item[] }>(
  detail: ReadDetail<Head, Item>,
  answer: ReadAnswer<Head, Timeline>,
  more: boolean,
  empty: Timeline,
): Timeline | null {
  if (!answer.ok) {
    detail.error = answer.error || 'Could not read the issue.';
    return null;
  }
  if (answer.issue) detail.head = answer.issue;
  const timeline = answer.timeline ?? empty;
  detail.items = more ? [...detail.items, ...timeline.items] : timeline.items;
  return timeline;
}

/**
 * Read an issue's page with `steps.fetch` and give the answer to `steps.apply`, unless a newer read of the page has taken its place.
 * The view is told (`bump`) when the read starts and when its answer is in.
 */
export async function readIssuePage<Head, Item, Answer>(
  view: { bump(): void },
  detail: ReadingDetail<Head, Item>,
  more: boolean,
  steps: { fetch: () => Promise<Answer>; apply: (answer: Answer) => void },
): Promise<void> {
  const request = ++detail.request;
  detail.loading = !more;
  detail.loadingMore = more;
  detail.error = null;
  view.bump();
  const answer = await steps.fetch();
  if (detail.request !== request) return;
  detail.loading = false;
  detail.loadingMore = false;
  steps.apply(answer);
  view.bump();
}
