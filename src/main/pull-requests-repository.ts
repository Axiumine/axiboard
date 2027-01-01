// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which GitHub repository a folder's remotes name: what every gh command of pull-requests.ts is run on.

import type { GitApi, GitRemoteEntry, ParsedRemote, RepoTarget } from './pull-requests-types';
import { present } from '../common/present';
import { maybe } from '../common/maybe';

/** A remote of the folder's repository that is on GitHub. */
type NamedRemote = ParsedRemote & { name: string };

/** One line of the Git configuration. */
type ConfigEntry = { key: string; value: string };

/** { host, owner, repo } from an https://, ssh:// or scp-like (git@host:owner/repo) URL, or null. */
export function parseGitHubRemote(url: unknown): ParsedRemote | null {
  if (!url || typeof url !== 'string') return null;
  const text = url.trim();
  // eslint-disable-next-line security/detect-unsafe-regex -- linear as written: the optional user ends at its own "@", and a host ends at the first "/" or ":"
  let m = /^[a-zA-Z][\w+.-]*:\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/(.+?)(?:\.git)?\/?$/.exec(text);
  // eslint-disable-next-line security/detect-unsafe-regex -- linear as written: the optional user ends at its own "@", and a host ends at the first ":"
  if (!m) m = /^(?:[^@\s/]+@)?([^:\s/]{2,}):(?!\/)(.+?)(?:\.git)?\/?$/.exec(text);
  if (!m) return null;
  let host = present(m[1], 'host').toLowerCase();
  // An ssh alias for a second account (Host github.com-work in ~/.ssh/config)
  // and GitHub's ssh-over-443 host are github.com to gh.
  if (host === 'ssh.github.com' || host.startsWith('github.com-')) host = 'github.com';
  const parts = present(m[2], 'path').split('/').filter(Boolean);
  if (parts.length !== 2) return null;
  const [owner, repo] = [present(parts[0], 'owner'), present(parts[1], 'repository')];
  if (!/^[\w.-]+$/.test(owner) || !/^[\w.-]+$/.test(repo)) return null;
  return { host, owner, repo };
}

/** github.com, GitHub Enterprise Cloud (*.ghe.com), and Enterprise servers with "github" in their name. */
export function isGitHubHost(host: string | null | undefined): boolean {
  if (!host) return false;
  return host === 'github.com' || host.endsWith('.ghe.com') || /(^|[.-])github([.-]|$)/.test(host);
}

function gitHubRemotes(list: GitRemoteEntry[]): NamedRemote[] {
  const remotes: NamedRemote[] = [];
  for (const remote of list) {
    const parsed = parseGitHubRemote(remote.url);
    if (parsed && isGitHubHost(parsed.host)) remotes.push({ name: remote.name, ...parsed });
  }
  return remotes;
}

/** The repository a line of the configuration marks as gh's default (`gh repo set-default`), if it marks one. */
function markedBy(entry: ConfigEntry, remotes: NamedRemote[]): NamedRemote | null {
  const m = /^remote\.(.+)\.gh-resolved$/.exec(entry.key || '');
  if (!m) return null;
  const remote = remotes.find((r) => r.name === m[1]);
  if (!remote) return null;
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored, and neither repetition can match the slash between them
  const value = (entry.value || '').trim();
  if (value === 'base') return remote;
  // gh repo set-default can also name another repository on that host.
  const other = /^([\w.-]+)\/([\w.-]+)$/.exec(value);
  return other ? { ...remote, owner: present(other[1], 'owner'), repo: present(other[2], 'repository') } : null;
}

async function markedDefault(git: GitApi, dir: string, remotes: NamedRemote[]): Promise<NamedRemote | null> {
  const config = await Promise.resolve(git.configListIncludes(dir)).catch((): ConfigEntry[] => []);
  for (const entry of maybe(config) || []) {
    const marked = markedBy(entry, remotes);
    if (marked) return marked;
  }
  return null;
}

/** The remote used when none is named or marked: origin, else upstream, else the first. */
const usualRemote = (remotes: NamedRemote[]): NamedRemote => remotes.find((r) => r.name === 'origin') || remotes.find((r) => r.name === 'upstream') || present(remotes[0], 'remote');

/**
 * The GitHub remotes of a repository and the one to use: `remoteName` when it
 * is one of them, else the one `gh repo set-default` marked, else origin, else
 * upstream, else the first. Null when no remote is on GitHub.
 */
export async function repositoryOf(git: GitApi, dir: string, remoteName?: string | null): Promise<RepoTarget | null> {
  const remotes = gitHubRemotes(await git.remoteList(dir));
  if (!remotes.length) return null;
  const named = remoteName ? remotes.find((r) => r.name === remoteName) : null;
  const chosen = named || (await markedDefault(git, dir, remotes)) || usualRemote(remotes);
  return {
    remote: chosen.name,
    host: chosen.host,
    owner: chosen.owner,
    repo: chosen.repo,
    remotes: remotes.map((r) => ({ name: r.name, host: r.host, slug: `${r.owner}/${r.repo}` })),
  };
}
