// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Git Graph's menus make from names and addresses, under the names the page calls them by: the next tag's name
// (shared/src/git-ref-name.ts), an issue's address and the page of a new pull request (shared/src/git-forge-links.ts).
// A leaf: it imports no module of the view but for types (menus.ts re-exports all of it).
import { pullRequestUrl } from '../../../../../shared/src/git-forge-links';
import type { MenuCtx } from './menu-types';

export { suggestNextTagName as gitGraphSuggestNextTagName } from '../../../../../shared/src/git-ref-name';
export { issueUrl as gitGraphBuildIssueUrl, newPullRequestUrl as gitGraphBuildPullRequestUrl, remoteInfo as gitGraphParseRemoteUrl } from '../../../../../shared/src/git-forge-links';

export function gitGraphResolvePullRequestUrl(ctx: MenuCtx, branchName: string | undefined, remoteName?: string): string | null {
  return pullRequestUrl({ provider: ctx.pullRequestProvider, remotes: ctx.remotes, defaultBranch: ctx.defaultBranch }, branchName, remoteName);
}
