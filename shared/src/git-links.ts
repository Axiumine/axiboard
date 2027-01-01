// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The addresses the History makes from names: an issue's, by the repository's Issue Linking, and the page of a new pull
// request, by its Pull Request Creation.
//
// Shared with the desktop app and Axiboard Server: no DOM, no Node.

type IssueLinking = { regex?: string | null | undefined; url?: string | null | undefined };

type PullRequestProvider = {
  kind?: string | undefined;
  name?: string | undefined;
  templateUrl?: string | undefined;
  sourceRemote?: string | undefined;
  destRemote?: string | undefined;
  destBranch?: string | undefined;
};

type RemoteAddress = { name: string; url?: string | undefined };

/** The Issue URL of a match of the Issue Regex: the template's $1…$8 are the match's groups. */
function issueUrlOf(template: string, match: RegExpExecArray): string {
  return template.replace(/\$([1-8])/g, (_, n: string) => match[Number(n)] ?? '');
}

/** The Issue Regex, compiled; null when there is none, or it is no regular expression. */
function issueRegex(linking: IssueLinking | null | undefined, flags: string): { re: RegExp; url: string } | null {
  if (!linking || !linking.regex || !linking.url) return null;
  try {
    // nosemgrep: ajinabraham.njsscan.dos.regex_injection.regex_injection_dos -- the user's own Issue Regex, or a repository file's only after the user's yes to it
    const re = new RegExp(linking.regex, flags); // eslint-disable-line security/detect-non-literal-regexp -- the user's own Issue Regex, or a repository file's only after the user's yes to it
    return { re, url: linking.url };
  } catch {
    return null;
  }
}

/** Whether an Issue Regex compiles, as its settings require; none does too. */
const isIssueRegex = (regex: string): boolean => !regex || issueRegex({ regex, url: '-' }, '') !== null;

/** The issue a text names, as a branch's name does; null when it names none. */
function buildIssueUrl(linking: IssueLinking | null | undefined, text: string | null | undefined): string | null {
  const made = issueRegex(linking, '');
  if (!made || !text) return null;
  const m = made.re.exec(text);
  return m ? issueUrlOf(made.url, m) : null;
}

/** A piece of a text, with the address of the issue it names when it names one. */
type IssuePart = { text: string; url?: string };

/** A commit subject in pieces: each issue it names is one, with its address. */
function issueParts(subject: string, linking: IssueLinking | null | undefined): IssuePart[] {
  const made = issueRegex(linking, 'g');
  if (!made) return [{ text: subject }];
  const parts: IssuePart[] = [];
  let lastIndex = 0;
  for (let m = made.re.exec(subject); m; m = made.re.exec(subject)) {
    if (m[0] === '') {
      made.re.lastIndex += 1;
      continue;
    } // never loop forever on a zero-width match
    parts.push({ text: subject.slice(lastIndex, m.index) }, { text: m[0], url: issueUrlOf(made.url, m) });
    lastIndex = m.index + m[0].length;
  }
  parts.push({ text: subject.slice(lastIndex) });
  return parts;
}

type RemoteInfo = { host: string; owner: string; repo: string };

/** Best-effort {host, owner, repo} of an https://, ssh:// or git@ remote address. */
function parseRemoteUrl(url: string | null | undefined): RemoteInfo | null {
  if (!url) return null;
  // eslint-disable-next-line security/detect-unsafe-regex -- linear: anchored, and each part ends at a character the part before it cannot take
  let m = /^[a-zA-Z][\w+.-]*:\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/(.+?)(?:\.git)?\/?$/.exec(url);
  if (!m) m = /^[^@]+@([^:]+):(.+?)(?:\.git)?\/?$/.exec(url);
  if (!m) return null;
  const parts = String(m[2]).split('/').filter(Boolean);
  const repo = parts.pop() || '';
  const owner = parts.join('/');
  return { host: String(m[1]), owner, repo };
}

type PullRequestInfo = Partial<Record<'sourceRemoteUrl' | 'sourceRemoteName' | 'sourceBranch' | 'destRemoteUrl' | 'destRemoteName' | 'destBranch', string | undefined>>;

type HostedPage = (dst: Partial<RemoteInfo>, sourceBranch: string | undefined, destBranch: string | undefined) => string;

/** A branch name in an address ('undefined' when there is none, as encodeURIComponent writes it). */
const encoded = (branch: string | undefined): string => encodeURIComponent(String(branch));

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
function buildPullRequestUrl(provider: PullRequestProvider | null | undefined, info: PullRequestInfo): string | null {
  if (!provider) return null;
  const src: Partial<RemoteInfo> = parseRemoteUrl(info.sourceRemoteUrl) || {};
  const dst: Partial<RemoteInfo> = parseRemoteUrl(info.destRemoteUrl) || src;
  const page = HOSTED_PAGES.get(provider.kind);
  if (page) return page(dst, info.sourceBranch, info.destBranch);
  if (provider.kind === 'custom' && provider.templateUrl) return customPage(provider.templateUrl, info, src, dst);
  return null;
}

type PullRequestAsked = {
  provider: PullRequestProvider | null | undefined;
  remotes: readonly RemoteAddress[] | null | undefined;
  /** The branch a pull request goes into when the provider names none. */
  defaultBranch: string | undefined;
  branch: string | undefined;
  /** The remote of the branch, for one of a remote. */
  remoteName?: string | undefined;
};

/** The remote of that name, else `otherwise`. */
const remoteNamed = (remotes: readonly RemoteAddress[], name: string, otherwise: RemoteAddress): RemoteAddress => remotes.find((r) => r.name === name) || otherwise;

/** The page of a new pull request from a branch; null without a provider or a remote. */
function pullRequestUrl({ provider, remotes, defaultBranch, branch, remoteName }: PullRequestAsked): string | null {
  const first = remotes?.[0];
  if (!provider || !remotes || !first) return null;
  const sourceRemoteName = provider.sourceRemote || remoteName || first.name;
  const sourceRemote = remoteNamed(remotes, sourceRemoteName, first);
  const destRemote = remoteNamed(remotes, provider.destRemote || sourceRemoteName, sourceRemote);
  return buildPullRequestUrl(provider, {
    sourceRemoteUrl: sourceRemote.url,
    sourceRemoteName: sourceRemote.name,
    sourceBranch: branch,
    destRemoteUrl: destRemote.url,
    destRemoteName: destRemote.name,
    destBranch: provider.destBranch || defaultBranch || 'main',
  });
}

export type { IssueLinking, PullRequestProvider };

export { issueUrlOf, isIssueRegex, buildIssueUrl, issueParts, parseRemoteUrl, buildPullRequestUrl, pullRequestUrl };
