// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which other open pull requests (GitLab: merge requests) change the same files as one of them. Main reads the paths
// (pull-request-overlap.ts, gitlab/merge-request-overlap.ts), the renderer draws the answer.

/** Another open pull request with the paths it changes; `cut` when it changes more than were read. */
export interface ChangedFiles {
  number: number;
  title: string;
  url: string;
  files: string[];
  cut: boolean;
}

/** One that shares files: `files` are only the shared ones. */
export type Overlap = Omit<ChangedFiles, 'cut'>;

export interface Overlaps {
  ok: true;
  items: Overlap[];
  /** Some open pull requests or some files were not compared. */
  incomplete: boolean;
}

/** `others` that share a file with `own`, in the order given; `unread` when there are more open ones than these. */
export function overlapOf(own: Pick<ChangedFiles, 'files' | 'cut'>, others: ChangedFiles[], unread: boolean): Overlaps {
  const mine = new Set(own.files);
  const items: Overlap[] = [];
  for (const { number, title, url, files } of others) {
    const shared = files.filter(path => mine.has(path));
    if (shared.length) items.push({ number, title, url, files: shared });
  }
  return { ok: true, items, incomplete: unread || own.cut || others.some(other => other.cut) };
}
