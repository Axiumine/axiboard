// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// repo-forges.ts — which services a project's repositories are on, so the Git tab shows the views each one has
// (shared/src/git-views.ts): GitHub's, GitLab's, both or neither.
//
// It reads the remotes git has in the folder and the names of their hosts. A host called git.example.com says nothing
// by its name: only then glab is asked which servers it is signed in to, because that goes over the network.

import * as git from './git';
import { glabHosts, knownHosts } from './gitlab/hosts';
import { isGitLabHost, parseGitLabRemote } from './gitlab/remote';
import { isGitHubHost, parseGitHubRemote } from './pull-requests';

export interface RepoForges {
  path: string;
  github: boolean;
  gitlab: boolean;
  /** The hosts of its remotes that are neither, as far as the app can tell: where a self-managed GitLab may be. */
  otherHosts: string[];
}

/** What glab says of the servers it is set up for. */
export interface GlabWord {
  /** Those it holds a login for. */
  hosts: ReadonlySet<string>;
  /** Those it has no login for, or no longer: GitLab's all the same. */
  signedOut: ReadonlySet<string>;
  /** It did not answer the last time: this is what it said before, if it ever did, and a host missing here may be GitLab's. */
  isSilent: boolean;
}

/** How long glab's word on its servers holds: asking again contacts each of them. */
const TRUSTED_MS = 5 * 60_000;
/** How long glab is left alone after it gave no answer: one that hangs takes half a minute each time. */
const SILENT_MS = 60_000;
let word: GlabWord = { hosts: new Set(), signedOut: new Set(), isSilent: true };
let askAgainAt = 0;
let asking: Promise<GlabWord> | null = null;

/** Asks glab. That it is not there, or that nobody is signed in, is an answer: it has no login for any server. */
async function askGlab(): Promise<GlabWord> {
  const listed = await glabHosts();
  if (!listed.ok && listed.code !== 'glab-missing' && listed.code !== 'glab-auth') return { ...word, isSilent: true };
  const logins = listed.ok ? listed.hosts : [];
  const hosts = knownHosts(logins);
  const named = [...logins.map(({ host }) => host), ...word.hosts, ...word.signedOut];
  return { hosts, signedOut: new Set(named.filter(host => !hosts.has(host))), isSilent: false };
}

/** The last thing glab said, without asking. */
export const lastGlabWord = (): GlabWord => word;

/** glab's word, asked again when it is old. No answer does not take the place of the last one: it is only tried again sooner. */
export async function glabWord(fresh = false): Promise<GlabWord> {
  if (!fresh && Date.now() < askAgainAt) return word;
  if (!fresh && asking) return asking;
  const mine = askGlab();
  asking = mine;
  try {
    const heard = await mine;
    // A later question, asked after a login, knows better.
    if (asking === mine) {
      word = heard;
      askAgainAt = Date.now() + (heard.isSilent ? SILENT_MS : TRUSTED_MS);
    }
    return heard;
  } finally {
    if (asking === mine) asking = null;
  }
}

/** The services and the hosts of one folder's remotes, by their names alone. A remote on GitHub's host that names no repository is passed over. */
export async function readForges(path: string): Promise<RepoForges> {
  const forges: RepoForges = { path, github: false, gitlab: false, otherHosts: [] };
  for (const { url } of await git.remoteList(path)) {
    if (isGitHubHost(parseGitHubRemote(url)?.host)) { forges.github = true; continue; }
    const host = parseGitLabRemote(url)?.host;
    if (!host || isGitHubHost(host)) continue;
    if (isGitLabHost(host)) forges.gitlab = true;
    else if (!forges.otherHosts.includes(host)) forges.otherHosts.push(host);
  }
  return forges;
}

/** The same, once glab has said which of the other hosts are GitLab servers. */
export function withTrusted(forges: RepoForges, hosts: ReadonlySet<string>): RepoForges {
  const otherHosts = forges.otherHosts.filter(host => !hosts.has(host));
  return { ...forges, gitlab: forges.gitlab || otherHosts.length < forges.otherHosts.length, otherHosts };
}

/** The services of each folder, in their order. `fresh` asks glab again: the user has just signed in to a server. */
export async function projectForges(folders: readonly string[], { fresh = false }: { fresh?: boolean } = {}): Promise<{ ok: true; repositories: RepoForges[] }> {
  const read = await Promise.all(folders.map(readForges));
  if (!read.some(forges => forges.otherHosts.length)) return { ok: true, repositories: read };
  const { hosts } = await glabWord(fresh);
  return { ok: true, repositories: read.map(forges => withTrusted(forges, hosts)) };
}
