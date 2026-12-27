// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// remote.ts — which GitLab project a folder is, from its git remotes.
//
// A GitLab project path has any number of groups before the project
// (`group/subgroup/project`), unlike GitHub's `owner/repo`. A host called
// git.example.com cannot be told from its name, so a remote counts as GitLab
// only on gitlab.com, on a host with "gitlab" in its name, or on a host the
// caller trusts: the ones glab is signed in to and the ones the user said are
// GitLab. Only the URL of a remote is read here: nothing is asked of the host.

import type { ErrorShape } from './glab';
import { messageIn } from '../../common/unknown-values';

/** A configured remote, as ../git's remoteList gives it. */
export interface RemoteEntry {
  name: string;
  url: string | null;
  pushUrl?: string | null;
}

/** What this module uses of ../git. */
export interface GitApi {
  remoteList(dir: string): Promise<RemoteEntry[]>;
  configListIncludes(dir: string): Promise<{ key: string; value: string }[]> | { key: string; value: string }[];
}

/** { host, path } of a remote: path is `group/subgroup/project`. */
export interface ParsedRemote {
  host: string;
  path: string;
}

export interface RemoteSummary {
  name: string;
  host: string;
  slug: string;
}

/** The project a view talks to, with the GitLab remotes it could have used. */
export interface ProjectTarget extends ParsedRemote {
  remote: string;
  remotes: RemoteSummary[];
}

/** Why no project was found; `otherHosts` are the hosts of the remotes that are not GitLab's as far as the app can tell. */
export type TargetFailure = (ErrorShape & { code: 'git-failed' }) | (ErrorShape & { code: 'no-remote'; otherHosts: string[] });

export type TargetResult = { target: ProjectTarget; failure?: undefined } | { failure: TargetFailure; target?: undefined };

export interface ResolveOptions {
  remoteName?: string | null;
  /** Hosts to take as GitLab besides gitlab.com and the ones named like it. */
  trusted?: ReadonlySet<string>;
}

type Named = ParsedRemote & { name: string };

const NO_GITLAB_REMOTE = 'This repository has no GitLab remote.';
const SEGMENT = /^[\w.-]+$/;
const SCHEME_URL = /^[a-z][\w+.-]*:\/\//i;
// GitLab's ssh over 443, and an ssh alias for a second account (Host gitlab.com-work in ~/.ssh/config).
const SSH_HOSTS = new Map([['altssh.gitlab.com', 'gitlab.com']]);
const SSH_ALIAS = /^gitlab\.com-.+$/;

let git: GitApi | null = null;

/**
 * Replace ../git (tests); with nothing, the real one is read when it is first needed.
 * @public the seam of the tests, which load this module by a computed path
 */
export function init(ctx: { git?: GitApi | null } = {}): void {
  git = ctx.git || null;
}

function loadGit(): GitApi {
  git ||= require('../git') as GitApi; // eslint-disable-line @typescript-eslint/no-require-imports -- ../git is CommonJS and loads late, like the GitHub modules'
  return git;
}

/** The host as GitLab's API knows it: lower case; ssh over 443 and the alias of a second ssh account are gitlab.com. */
function normalHost(host: string, viaSsh: boolean): string {
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- a fixed, anchored pattern with one quantifier
  const lower = host.toLowerCase();
  if (!viaSsh) return lower;
  return SSH_ALIAS.test(lower) ? 'gitlab.com' : (SSH_HOSTS.get(lower) ?? lower);
}

function decoded(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** The project path of a remote's path: at least a group and a project, each a plain name, never `.` or `..`. */
function projectPath(remotePath: string): string | null {
  const segments = remotePath.split('/').filter(Boolean).map(decoded);
  const last = segments.pop();
  if (last !== undefined) segments.push(last.endsWith('.git') ? last.slice(0, -'.git'.length) : last);
  const plain = segments.length >= 2 && segments.every((segment) => SEGMENT.test(segment) && segment !== '.' && segment !== '..');
  return plain ? segments.join('/') : null;
}

/** { host, path } of a URL with a scheme. The port of an https URL stays in the host (the API is there); an ssh one's does not. */
function parseSchemeUrl(text: string): ParsedRemote | null {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  const web = url.protocol === 'https:' || url.protocol === 'http:';
  const path = projectPath(url.pathname);
  if (!path || !url.hostname) return null;
  return { host: normalHost(web ? url.host : url.hostname, !web), path };
}

/** { host, path } of an scp-like remote: git@host:group/project.git. */
function parseScp(text: string): ParsedRemote | null {
  const colon = text.indexOf(':');
  if (colon < 2 || text.charAt(colon + 1) === '/') return null;
  const head = text.slice(0, colon);
  const host = head.slice(head.lastIndexOf('@') + 1);
  const path = projectPath(text.slice(colon + 1));
  return host && !host.includes('/') && path ? { host: normalHost(host, true), path } : null;
}

/**
 * { host, path } from an https://, ssh://, git:// or scp-like (git@host:group/project) URL, or null for a local
 * path and anything no project can be told from. The user name, password or token of a URL never reach the result.
 */
export function parseGitLabRemote(url: unknown): ParsedRemote | null {
  if (!url || typeof url !== 'string') return null;
  const text = url.trim();
  return SCHEME_URL.test(text) ? parseSchemeUrl(text) : parseScp(text);
}

/** gitlab.com, and any host with "gitlab" as a word of its name (gitlab.example.com, code-gitlab.example.net). */
export function looksLikeGitLab(host: string | null | undefined): boolean {
  if (!host) return false;
  return host === 'gitlab.com' || /(^|[.-])gitlab([.-]|$)/.test(host);
}

/** Whether a remote on `host` is GitLab's: it looks so, or the caller trusts the host. */
export function isGitLabHost(host: string, trusted: ReadonlySet<string> = new Set()): boolean {
  return looksLikeGitLab(host) || trusted.has(host);
}

/** What glab wrote in `remote.<name>.glab-resolved`: `base` (the remote itself) or `base:group/project`. */
function resolvedChoice(value: string): { path: string | null } | null {
  const text = value.trim();
  if (text === 'base') return { path: null };
  const named = text.startsWith('base:') ? projectPath(text.slice('base:'.length)) : null;
  return named ? { path: named } : null;
}

/** The remote glab marked as the base of the project (`glab repo set-default`), with the path it names, if any. */
async function glabChoice(dir: string, remotes: Named[]): Promise<Named | null> {
  const config = await Promise.resolve(loadGit().configListIncludes(dir)).catch(() => [] as { key: string; value: string }[]);
  for (const entry of config) {
    const m = /^remote\.(.+)\.glab-resolved$/.exec(entry.key);
    const remote = m ? remotes.find((r) => r.name === m[1]) : undefined;
    const choice = remote ? resolvedChoice(entry.value) : null;
    if (remote && choice) return { ...remote, path: choice.path ?? remote.path };
  }
  return null;
}

/** The GitLab remotes among `list`, as { name, host, path }. */
function gitlabRemotes(list: RemoteEntry[], trusted: ReadonlySet<string>): Named[] {
  const found: Named[] = [];
  for (const remote of list) {
    const parsed = parseGitLabRemote(remote.url);
    if (parsed && isGitLabHost(parsed.host, trusted)) found.push({ name: remote.name, ...parsed });
  }
  return found;
}

/** The hosts that are GitHub's: github.com, a name with a github part, and a GitHub Enterprise Cloud one (one pattern each: an anchor in an alternation reads ambiguously). */
const GITHUB_HOSTS = [/(?:^|[.-])github(?:[.-]|$)/, /\.ghe\.com$/];

/** The hosts of the remotes that are not on a GitHub host, once each: where a self-managed GitLab may be. */
function otherHosts(list: RemoteEntry[]): string[] {
  const hosts = new Set<string>();
  for (const remote of list) {
    const parsed = parseGitLabRemote(remote.url);
    if (parsed && !GITHUB_HOSTS.some((pattern) => pattern.test(parsed.host))) hosts.add(parsed.host);
  }
  return [...hosts];
}

/** The remote to use: the one asked for, else glab's base, else origin, else upstream, else the first. */
async function chooseRemote(dir: string, remotes: Named[], remoteName: string | null): Promise<Named | undefined> {
  const asked = remoteName ? remotes.find((r) => r.name === remoteName) : undefined;
  if (asked) return asked;
  const marked = await glabChoice(dir, remotes);
  return marked ?? remotes.find((r) => r.name === 'origin') ?? remotes.find((r) => r.name === 'upstream') ?? remotes[0];
}

/**
 * The GitLab remotes of a repository and the one to use: `remoteName` when it is one of them, else the one glab
 * marked as the base (`glab repo set-default`), else origin, else upstream, else the first. A failure when no
 * remote is on GitLab, or git cannot read the folder.
 */
export async function resolveProject(dir: string, { remoteName = null, trusted = new Set() }: ResolveOptions = {}): Promise<TargetResult> {
  let list: RemoteEntry[];
  try {
    list = await loadGit().remoteList(dir);
  } catch (err) {
    return { failure: { error: messageIn(err) || String(err), code: 'git-failed' } };
  }
  const remotes = gitlabRemotes(list, trusted);
  const chosen = await chooseRemote(dir, remotes, remoteName);
  if (!chosen) return { failure: { error: NO_GITLAB_REMOTE, code: 'no-remote', otherHosts: otherHosts(list) } };
  return {
    target: {
      remote: chosen.name,
      host: chosen.host,
      path: chosen.path,
      remotes: remotes.map((r) => ({ name: r.name, host: r.host, slug: r.path })),
    },
  };
}
