// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Git Graph's menus make from names and addresses: the next tag's name, an issue's address and the page of a
// new pull request. A leaf: it imports no module of the view but for types (menus.ts re-exports all of it).
import { present } from '../../../../common/present';
import { encoded } from './menu-values';
import type { GgRemote, IssueLinking, PullRequestProvider, MenuCtx } from './menu-types';

/** A tag name as its prefix, the number after it and the rest; null with no number, or with a line end after it. */
function numberedName(name: string): { prefix: string; lead: number; rest: string } | null {
  const m = /^(\D*)(\d+)/.exec(name);
  if (!m) return null;
  const rest = name.slice(m[0].length);
  if (/[\n\r\u2028\u2029]/.test(rest)) return null;
  return { prefix: present(m[1], 'prefix of the tag name'), lead: Number(m[2]), rest };
}

/**
 * Best-effort "next tag" suggestion for the Add Tag dialog's Name field: of
 * the existing tag names that start with a leading integer (optionally after
 * a non-digit prefix, e.g. "v2.0"), bumps the highest one's leading number by
 * one and keeps the rest of the name as-is ("v2.0" -> "v3.0"). Returns '' when
 * no tag matches that shape, leaving the field for the user to fill in.
 */
export function gitGraphSuggestNextTagName(existingNames: readonly (string | null | undefined)[] | null | undefined): string {
  let best: { prefix: string; lead: number; rest: string } | null = null;
  for (const name of existingNames || []) {
    const numbered = numberedName(name || '');
    if (numbered && (!best || numbered.lead > best.lead)) best = numbered;
  }
  return best ? `${best.prefix}${best.lead + 1}${best.rest}` : '';
}

// --- Issue Linking / Pull Request URL building ---

/** Substitutes a regex's capture groups into an "Issue URL" $1.."$8 template. */
export function gitGraphBuildIssueUrl(issueLinking: IssueLinking | null | undefined, text: string | null | undefined): string | null {
  if (!issueLinking || !issueLinking.regex || !issueLinking.url || !text) return null;
  let re: RegExp;
  try {
    // nosemgrep: ajinabraham.njsscan.dos.regex_injection.regex_injection_dos -- the user's own Issue Regex, or a repository file's only after the user's yes to it
    re = new RegExp(issueLinking.regex); // eslint-disable-line security/detect-non-literal-regexp -- the user's own Issue Regex, or a repository file's only after the user's yes to it
  } catch {
    return null;
  }
  const m = re.exec(text);
  if (!m) return null;
  return issueLinking.url.replace(/\$([1-8])/g, (_, n: string) => m[Number(n)] ?? '');
}

interface RemoteInfo {
  host: string;
  owner: string;
  repo: string;
}

/** Best-effort {host, owner, repo} extraction from an https://, ssh://, or git@ remote URL. */
export function gitGraphParseRemoteUrl(url: string | null | undefined): RemoteInfo | null {
  if (!url) return null;
  // eslint-disable-next-line security/detect-unsafe-regex -- linear: anchored, and each part ends at a character the part before it cannot take
  let m = /^[a-zA-Z][\w+.-]*:\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/(.+?)(?:\.git)?\/?$/.exec(url);
  if (!m) m = /^[^@]+@([^:]+):(.+?)(?:\.git)?\/?$/.exec(url);
  if (!m) return null;
  const host = present(m[1], 'host of the remote URL');
  const parts = present(m[2], 'path of the remote URL').split('/').filter(Boolean);
  const repo = parts.pop() || '';
  const owner = parts.join('/');
  return { host, owner, repo };
}

type PullRequestInfo = Partial<Record<'sourceRemoteUrl' | 'sourceRemoteName' | 'sourceBranch' | 'destRemoteUrl' | 'destRemoteName' | 'destBranch', string | undefined>>;

type HostedPage = (dst: Partial<RemoteInfo>, sourceBranch: string | undefined, destBranch: string | undefined) => string;

/** The page of a new pull request on each host known by its kind, on the destination's repository. */
const HOSTED_PAGES = new Map<string | undefined, HostedPage>([
  ['github', (dst, sourceBranch, destBranch) => `https://github.com/${dst.owner}/${dst.repo}/compare/${encoded(destBranch)}...${encoded(sourceBranch)}?expand=1`],
  ['gitlab', (dst, sourceBranch, destBranch) => `https://gitlab.com/${dst.owner}/${dst.repo}/-/merge_requests/new?merge_request%5Bsource_branch%5D=${encoded(sourceBranch)}&merge_request%5Btarget_branch%5D=${encoded(destBranch)}`],
  ['bitbucket', (dst, sourceBranch, destBranch) => `https://bitbucket.org/${dst.owner}/${dst.repo}/pull-requests/new?source=${encoded(sourceBranch)}&dest=${encoded(destBranch)}`],
]);

/** A custom provider's address: $1…$8 of its template are the names of the two sides. */
function customPage(template: string, info: PullRequestInfo, src: Partial<RemoteInfo>, dst: Partial<RemoteInfo>): string {
  const values = [info.sourceRemoteName || '', src.owner || '', src.repo || '', info.sourceBranch || '', info.destRemoteName || '', dst.owner || '', dst.repo || '', info.destBranch || ''];
  return template.replace(/\$([1-8])/g, (_, n: string) => values[Number(n) - 1] || '');
}

/** Built-in GitHub/GitLab/Bitbucket URL schemes, plus our own $1-$8 custom-provider mapping. */
export function gitGraphBuildPullRequestUrl(provider: PullRequestProvider | null | undefined, info: PullRequestInfo): string | null {
  if (!provider) return null;
  const src: Partial<RemoteInfo> = gitGraphParseRemoteUrl(info.sourceRemoteUrl) || {};
  const dst: Partial<RemoteInfo> = gitGraphParseRemoteUrl(info.destRemoteUrl) || src;
  const page = HOSTED_PAGES.get(provider.kind);
  if (page) return page(dst, info.sourceBranch, info.destBranch);
  if (provider.kind === 'custom' && provider.templateUrl) return customPage(provider.templateUrl, info, src, dst);
  return null;
}

/** The remote of that name, else `otherwise`. */
const remoteNamed = (remotes: readonly GgRemote[], name: string | undefined, otherwise: GgRemote): GgRemote => remotes.find((r) => r.name === name) || otherwise;

export function gitGraphResolvePullRequestUrl(ctx: MenuCtx, branchName: string | undefined, remoteName?: string): string | null {
  const provider = ctx.pullRequestProvider;
  if (!provider || !ctx.remotes || !ctx.remotes.length) return null;
  const remotes = ctx.remotes;
  const first = present(remotes[0], 'first remote');
  const sourceRemoteName = provider.sourceRemote || remoteName || first.name;
  const sourceRemote = remoteNamed(remotes, sourceRemoteName, first);
  const destRemoteName = provider.destRemote || sourceRemoteName;
  const destRemote = remoteNamed(remotes, destRemoteName, sourceRemote);
  return gitGraphBuildPullRequestUrl(provider, {
    sourceRemoteUrl: sourceRemote.url,
    sourceRemoteName: sourceRemote.name,
    sourceBranch: branchName,
    destRemoteUrl: destRemote.url,
    destRemoteName: destRemote.name,
    destBranch: provider.destBranch || ctx.defaultBranch || 'main',
  });
}
