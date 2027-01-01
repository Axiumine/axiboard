// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Git Graph's menus make from names and addresses: the next tag's name, an issue's address and the page of a
// new pull request. A leaf: it imports no module of the view but for types (menus.ts re-exports all of it).
import { pullRequestUrl } from '../../../../../shared/src/git-links';
import type { MenuCtx } from './menu-types';

// The names and the addresses are made in shared/src: Axiboard Server's History makes them too.
export { suggestNextTagName as gitGraphSuggestNextTagName } from '../../../../../shared/src/git-dialogs';
export { buildIssueUrl as gitGraphBuildIssueUrl, buildPullRequestUrl as gitGraphBuildPullRequestUrl, parseRemoteUrl as gitGraphParseRemoteUrl } from '../../../../../shared/src/git-links';

export function gitGraphResolvePullRequestUrl(ctx: MenuCtx, branchName: string | undefined, remoteName?: string): string | null {
  return pullRequestUrl({ provider: ctx.pullRequestProvider, remotes: ctx.remotes, defaultBranch: ctx.defaultBranch, branch: branchName, remoteName });
}
