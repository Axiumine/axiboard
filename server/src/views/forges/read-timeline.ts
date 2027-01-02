// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pages of a GitHub timeline, of a pull request or of an issue, read one after the other.

interface Paged {
  readonly timeline?: { readonly hasNextPage: boolean; readonly endCursor: string | null } | undefined;
}

/** Where the page after this one starts, or null when it is the last. */
const nextOf = ({ timeline }: Paged): string | null => (timeline?.hasNextPage ? timeline.endCursor : null);

/** The first page, which alone has what the timeline is of, up to `count` pages in all, and whether there are more. */
export async function readTimeline<T extends Paged>(read: (after: string | null) => Promise<T>, count: number): Promise<{ first: T; pages: T[]; hasMore: boolean }> {
  const first = await read(null);
  const pages = [first];
  let after = nextOf(first);
  while (pages.length < count && after !== null) {
    const page = await read(after);
    pages.push(page);
    after = nextOf(page);
  }
  return { first, pages, hasMore: after !== null };
}
