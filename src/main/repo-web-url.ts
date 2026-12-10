// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// repo-web-url.js — the web page of a folder's repository (on GitHub, GitLab,
// Bitbucket, Azure DevOps or another git host), worked out from its remotes.
// The button beside a repository's name opens it (src/renderer/views/project-env/repo-web-link.ts).
// Only the URL of a remote is read: nothing is asked of the host.

import path from 'path';

/** A configured remote, as ./git's remoteList gives it. */
export interface RemoteEntry {
  name: string;
  url: string | null;
  pushUrl?: string | null;
}

/** What this module uses of ./git, which is not converted yet. */
interface GitApi {
  remoteList(dir: string): Promise<RemoteEntry[]>;
}

export interface FolderWebUrlResult {
  ok: true;
  url: string | null;
}

const git = require('./git') as GitApi;

const SSH_PROTOCOLS = new Set(['ssh:', 'git:', 'git+ssh:', 'ssh+git:']);

// Hosts that take git over ssh under another name than the one of their pages.
const SSH_HOSTS = new Map([
  ['ssh.github.com', 'github.com'],
  ['altssh.gitlab.com', 'gitlab.com'],
  ['altssh.bitbucket.org', 'bitbucket.org'],
]);
// An alias for a second account (Host github.com-work in ~/.ssh/config).
const SSH_ALIAS_RE = /^(github\.com|gitlab\.com|bitbucket\.org)-.+$/;
// Azure DevOps over ssh names a repository v3/ORG/PROJECT/REPO.
const AZURE_SSH_HOSTS = new Set(['ssh.dev.azure.com', 'vs-ssh.visualstudio.com']);

function decodeSegment(segment: string): string {
  try { return decodeURIComponent(segment); } catch { return segment; }
}

/** A remote's path as its segments, without the slashes around it and the final ".git". */
function pathSegments(remotePath: string): string[] {
  const segments = remotePath.split('/').filter(Boolean).map(decodeSegment);
  if (segments.length) segments.push((segments.pop() as string).replace(/\.git$/, ''));
  return segments.filter(Boolean);
}

function pageUrl(protocol: string, host: string, segments: string[]): string | null {
  if (!segments.length || segments.some(s => s === '.' || s === '..')) return null;
  return `${protocol}//${host}/${segments.map(encodeURIComponent).join('/')}`;
}

function sshPageUrl(sshHost: string, remotePath: string): string | null {
  const lower = sshHost.toLowerCase();
  const alias = SSH_ALIAS_RE.exec(lower);
  const host: string = alias ? alias[1] : SSH_HOSTS.get(lower) || lower;
  // A name without a dot is an alias of ~/.ssh/config: no page can be told from it.
  if (!/^[\w-]+(\.[\w-]+)+$/.test(host)) return null;
  const segments = pathSegments(remotePath);
  // A path in the home folder of a server's account is not a hosted repository.
  if (segments[0]?.startsWith('~')) return null;
  if (AZURE_SSH_HOSTS.has(host)) {
    if (segments.length !== 4 || segments[0] !== 'v3') return null;
    const [, org, project, repo] = segments;
    return pageUrl('https:', 'dev.azure.com', [org, project, '_git', repo]);
  }
  return pageUrl('https:', host, segments);
}

/**
 * The web page of a repository, from the URL of one of its remotes: http(s),
 * ssh://, git:// or scp-like (git@host:owner/repo). Null for a local path and
 * for anything else no page can be told from. The user name, password or token
 * a URL carries never reach the page's.
 */
export function remoteWebUrl(url: unknown): string | null {
  const text = typeof url === 'string' ? url.trim() : '';
  if (/^[a-z][\w+.-]*:\/\//i.test(text)) {
    let parsed: URL;
    try { parsed = new URL(text); } catch { return null; }
    // The pages are where the clone is: the same protocol, host and port.
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return pageUrl(parsed.protocol, parsed.host, pathSegments(parsed.pathname));
    }
    // The port of an ssh or git URL is not the one of the pages.
    return SSH_PROTOCOLS.has(parsed.protocol) ? sshPageUrl(parsed.hostname, parsed.pathname) : null;
  }
  // [user@]host:path. A "host" of one letter is a Windows drive.
  const scp = /^(?:[^@/\\\s]+@)?([^/\\:@\s]{2,}):(.+)$/.exec(text);
  return scp ? sshPageUrl(scp[1], scp[2]) : null;
}

const remoteRank = (name: string): number => (name === 'origin' ? 0 : name === 'upstream' ? 1 : 2);

/** The page that stands for a repository: origin's, else upstream's, else the one of the first remote that has a page. */
export function repositoryWebUrl(remotes: readonly RemoteEntry[] | null | undefined): string | null {
  const ordered = [...(remotes || [])].sort((a, b) => remoteRank(a.name) - remoteRank(b.name));
  for (const remote of ordered) {
    const page = remoteWebUrl(remote.url);
    if (page) return page;
  }
  return null;
}

/** { ok, url } for a folder: its repository's page; url null outside a repository and without a remote that has one. */
export async function folderWebUrl(folderPath: string | null | undefined): Promise<FolderWebUrlResult> {
  // A relative or empty path would be read from the app's own working folder.
  if (!folderPath || !path.isAbsolute(folderPath)) return { ok: true, url: null };
  return { ok: true, url: repositoryWebUrl(await git.remoteList(folderPath)) };
}
