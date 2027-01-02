// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Code Review of a commit, or of a comparison: which of its files were read. It is kept in the repository's settings
// on the computer, under the commit's hash or `from..to`, so the computer and every device go on from the same place.
import { useQueryClient } from '@tanstack/react-query';

import { useCapability } from '@/store/connection';
import type { RepoConfig, ReviewRecord } from '@axiboard/shared/git-graph-options';
import { attempt, call, configKey, readConfig, useRepoConfigs } from './graph-settings';
import { vcsOf } from './vcs';

export type CodeReview = {
  /** The files read so far; null with no review open. */
  reviewed: ReadonlySet<string> | null;
  start: () => Promise<void>;
  end: () => Promise<void>;
  mark: (path: string, isReviewed: boolean) => Promise<void>;
  /** A file was opened: it counts as read, in a review. */
  seen: (path: string) => void;
};

type Kept = { config?: RepoConfig };

/** `of`: the commit's hash or the comparison's `from..to`. Null where there can be no review: nothing open, Mercurial, an older computer. */
export function useCodeReview(projectId: string, folder: string, of: string | null): CodeReview | null {
  const client = useQueryClient();
  const supported = useCapability('set-git-graph-repo-config') && vcsOf(projectId) === 'git';
  const [config] = useRepoConfigs(projectId, [folder]);
  if (!supported || !of || !config) return null;
  const key = configKey(projectId, folder);
  const record = config.codeReview?.[of];
  const reviewed = record ? new Set(record.reviewedPaths ?? []) : null;

  // What is kept here changes at once, so one mark after another starts from the last; a refusal reads it again.
  const keep = async (change: (now: ReviewRecord | undefined) => ReviewRecord | null) => {
    const held = client.getQueryData<Kept>(key)?.config?.codeReview ?? {};
    const { [of]: now, ...others } = held;
    const next = change(now);
    const codeReview = next ? { ...others, [of]: next } : others;
    client.setQueryData<Kept>(key, (was) => ({ ...was, config: { ...was?.config, codeReview } }));
    const done = await attempt('Code Review', () => call('set-git-graph-repo-config', [projectId, folder, { codeReview }]));
    if (!done) await client.invalidateQueries({ queryKey: key });
  };
  const mark: CodeReview['mark'] = (path, isReviewed) =>
    keep((now) => {
      const paths = new Set(now?.reviewedPaths ?? []);
      if (isReviewed) paths.add(path);
      else paths.delete(path);
      return { ...now, reviewedPaths: [...paths] };
    });
  return {
    reviewed,
    // The reviews of the computer and of other devices are read first: they are saved all together.
    start: async () => {
      await client.fetchQuery({ ...readConfig(projectId, folder), staleTime: 0 }).catch(() => {});
      await keep((now) => now ?? { reviewedPaths: [], startedAt: Date.now() });
    },
    end: () => keep(() => null),
    mark,
    seen: (path) => {
      if (reviewed && !reviewed.has(path)) void mark(path, true);
    },
  };
}
