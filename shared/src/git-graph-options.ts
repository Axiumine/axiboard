// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A repository's own settings of the Git Graph, and what they ask of get-project-git-graph.
//
// Shared with the phone app and Axiboard Server: no DOM, no Node.

import type { PullRequestProvider } from './git-forge-links';

/** The review of a commit (by its hash) or of a comparison (`from..to`): which of its files were read. */
type ReviewRecord = { reviewedPaths?: string[]; startedAt?: number };

type RepoConfig = {
  customDisplayName?: string | null;
  issueLinking?: { regex?: string; url?: string; useGlobally?: boolean } | null;
  pullRequestProvider?: PullRequestProvider | null;
  codeReview?: Record<string, ReviewRecord>;
  commitsOrder?: string;
  onLoadShowSpecificBranches?: string[];
  fetchAvatars?: boolean | null;
  perRemoteVisibility?: Record<string, boolean>;
  [flag: string]: unknown;
};

/** What get-project-git-graph is asked for, as the repository's settings say. */
function graphOptions(config: RepoConfig | undefined) {
  const on = (key: string): boolean => config?.[key] !== false;
  return {
    order: config?.commitsOrder || 'date',
    showRemote: on('showRemoteBranches'),
    showTags: on('showTags'),
    showStashes: on('showStashes'),
    showUncommittedChanges: on('showUncommittedChanges'),
    includeReflogCommits: !!config?.['includeCommitsMentionedByReflogs'],
    firstParentOnly: !!config?.['onlyFollowFirstParent'],
  };
}

export type { RepoConfig, ReviewRecord };

export { graphOptions };
