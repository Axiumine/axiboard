// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A repository's own settings of the Git Graph, and what they ask of get-project-git-graph.
//
// Shared with the phone app and Axiboard Server: no DOM, no Node.

type RepoConfig = {
  customDisplayName?: string | null;
  issueLinking?: { regex?: string; url?: string; useGlobally?: boolean } | null;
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

export type { RepoConfig };

export { graphOptions };
