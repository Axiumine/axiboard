// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pages the Git Graph leads to: the issue a branch's name or a commit's subject names (Issue Linking) and the page of
// a new pull request (Pull Request Creation), as the repository's settings say.
//
// Shared with the phone app and Axiboard Server: no DOM, no Node.
import { textOf } from './text-of';

type IssueLinking = { regex?: string | null | undefined; url?: string | null | undefined };

/** How a repository's pull requests are made: `kind` names the service, 'custom' one with an address of its own. */
type PullRequestProvider = {
  kind?: string | undefined;
  name?: string | undefined;
  templateUrl?: string | undefined;
  sourceRemote?: string | undefined;
  destRemote?: string | undefined;
  destBranch?: string | undefined;
};

type RemoteAddress = { name: string; url?: string | undefined };

/** The services whose pages are known, and 'custom'. */
const PROVIDERS: readonly { value: string; label: string }[] = [
  { value: 'github', label: 'GitHub' },
  { value: 'gitlab', label: 'GitLab' },
  { value: 'bitbucket', label: 'Bitbucket' },
  { value: 'custom', label: 'Custom' },
];

/** The Issue URL of a match of the Issue Regex: $1…$8 of the template are what the regex took. */
function issueUrlOf(template: string, match: RegExpExecArray): string {
  return template.replace(/\$([1-8])/g, (_, n: string) => match[Number(n)] ?? '');
}

/** The Issue Regex, compiled, with its Issue URL; null when one is missing, or it is no regular expression. */
function issueRegex(linking: IssueLinking | null | undefined, flags: string): { re: RegExp; url: string } | null {
  if (!linking?.regex || !linking.url) return null;
  try {
    // nosemgrep: ajinabraham.njsscan.dos.regex_injection.regex_injection_dos -- the user's own Issue Regex, or a repository file's only after the user's yes to it
    return { re: new RegExp(linking.regex, flags), url: linking.url }; // eslint-disable-line security/detect-non-literal-regexp -- the user's own Issue Regex, or a repository file's only after the user's yes to it
  } catch {
    return null;
  }
}

/** Whether an Issue Regex compiles, as its settings require; none does too. */
const isIssueRegex = (regex: string): boolean => !regex || issueRegex({ regex, url: '-' }, '') !== null;

/** The address of the issue that `text` names, as a branch's name does; null when it names none. */
function issueUrl(linking: IssueLinking | null | undefined, text: string | null | undefined): string | null {
  const made = issueRegex(linking, '');
  if (!made || !text) return null;
  const m = made.re.exec(text);
  return m && issueUrlOf(made.url, m);
}

/** A piece of a text, with the address of the issue it names when it names one. */
type IssuePart = { text: string; url?: string };

/** A commit's subject in pieces: each issue it names is one, with its address. */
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

/** Best-effort {host, owner, repo} of an https://, ssh:// or git@ address. */
function remoteInfo(url: string | null | undefined): RemoteInfo | null {
  if (!url) return null;
  // eslint-disable-next-line security/detect-unsafe-regex -- linear: anchored, and each part ends at a character the part before it cannot take
  const m = /^[a-zA-Z][\w+.-]*:\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/(.+?)(?:\.git)?\/?$/.exec(url) ?? /^[^@]+@([^:]+):(.+?)(?:\.git)?\/?$/.exec(url);
  if (!m) return null;
  const parts = textOf(m[2]).split('/').filter(Boolean);
  const repo = parts.pop() || '';
  return { host: textOf(m[1]), owner: parts.join('/'), repo };
}

type PullRequestInfo = Partial<Record<'sourceRemoteUrl' | 'sourceRemoteName' | 'sourceBranch' | 'destRemoteUrl' | 'destRemoteName' | 'destBranch', string | undefined>>;
type HostedPage = (dst: Partial<RemoteInfo>, source: string, dest: string) => string;

/** The page of a new pull request on each service known by its kind, on the destination's repository. */
const HOSTED_PAGES: ReadonlyMap<string | undefined, HostedPage> = new Map([
  ['github', (dst, source, dest) => `https://github.com/${dst.owner}/${dst.repo}/compare/${dest}...${source}?expand=1`],
  ['gitlab', (dst, source, dest) => `https://gitlab.com/${dst.owner}/${dst.repo}/-/merge_requests/new?merge_request%5Bsource_branch%5D=${source}&merge_request%5Btarget_branch%5D=${dest}`],
  ['bitbucket', (dst, source, dest) => `https://bitbucket.org/${dst.owner}/${dst.repo}/pull-requests/new?source=${source}&dest=${dest}`],
]);

/** A branch name in an address ('undefined' when there is none, as encodeURIComponent writes it). */
const encoded = (branch: string | undefined): string => encodeURIComponent(String(branch));

/** A custom provider's address: $1…$8 of its template are the names of the two sides. */
function customPage(template: string, info: PullRequestInfo, src: Partial<RemoteInfo>, dst: Partial<RemoteInfo>): string {
  const values = [info.sourceRemoteName, src.owner, src.repo, info.sourceBranch, info.destRemoteName, dst.owner, dst.repo, info.destBranch];
  return template.replace(/\$([1-8])/g, (_, n: string) => values[Number(n) - 1] || '');
}

/** The page of a new pull request between these two sides; null when the provider has none. */
function newPullRequestUrl(provider: PullRequestProvider | null | undefined, info: PullRequestInfo): string | null {
  if (!provider) return null;
  const src = remoteInfo(info.sourceRemoteUrl) ?? {};
  const dst = remoteInfo(info.destRemoteUrl) ?? src;
  const page = HOSTED_PAGES.get(provider.kind);
  if (page) return page(dst, encoded(info.sourceBranch), encoded(info.destBranch));
  return provider.kind === 'custom' && provider.templateUrl ? customPage(provider.templateUrl, info, src, dst) : null;
}

/** What the page of a new pull request is made from: the repository's settings and its remotes. */
type PullRequestFrom = { provider?: PullRequestProvider | null | undefined; remotes?: readonly RemoteAddress[] | null | undefined; defaultBranch?: string | null | undefined };

/** The page of a new pull request of a branch: of `remote`'s, or of a local one, pushed to the remote the settings say. */
function pullRequestUrl({ provider, remotes, defaultBranch }: PullRequestFrom, branch: string | undefined, remote?: string): string | null {
  const first = remotes?.[0];
  if (!provider || !remotes || !first) return null;
  const named = (name: string | undefined, otherwise: RemoteAddress): RemoteAddress => remotes.find((one) => one.name === name) ?? otherwise;
  const from = provider.sourceRemote || remote || first.name;
  const source = named(from, first);
  const dest = named(provider.destRemote || from, source);
  return newPullRequestUrl(provider, { sourceRemoteUrl: source.url, sourceRemoteName: source.name, sourceBranch: branch, destRemoteUrl: dest.url, destRemoteName: dest.name, destBranch: provider.destBranch || defaultBranch || 'main' });
}

export type { IssueLinking, PullRequestProvider, RemoteAddress };

export { PROVIDERS, issueUrlOf, isIssueRegex, issueUrl, issueParts, remoteInfo, newPullRequestUrl, pullRequestUrl };
