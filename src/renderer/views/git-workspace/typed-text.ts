// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether a view of GitHub or of GitLab holds something the user is writing: a comment that is not sent, a text or a title
// being edited, a new issue or merge request.

type Drafts = ReadonlyMap<string, string>;

const hasText = (texts: readonly (string | undefined)[]): boolean => texts.some((text) => text?.trim());

interface Pages {
  /** The page in sight: the list, that of an issue or of a merge request, or that of a new one. */
  view: { kind: string; number?: number; iid?: number };
  details: ReadonlyMap<number, { editing: string | null; drafts: Drafts }>;
  draft: { title: string; body?: string; description?: string } | null;
}

/** In the pages of the issues or of the merge requests of GitLab: a page that was left keeps its comments, and nothing else. */
export function isWritingIn(pages: Pages | null): boolean {
  if (!pages) return false;
  const { view, details, draft } = pages;
  if (view.kind === 'new' && draft && hasText([draft.title, draft.body, draft.description])) return true;
  const inSight = details.get(view.number ?? view.iid ?? -1);
  return !!inSight?.editing || [...details.values()].some(({ drafts }) => hasText([...drafts.values()]));
}

/** In the list of the pull requests, where they open in place. */
export const isWritingPull = ({ drafts, titleEdit }: { drafts: Drafts; titleEdit: unknown }): boolean => !!titleEdit || hasText([...drafts.values()]);
