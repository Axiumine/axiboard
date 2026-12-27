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
/**
 * How long it holds when it left something open: glab said nothing, and one that hangs takes half a minute each time, or
 * it has no login for a server asked about, where the user may be signing in.
 */
const OPEN_MS = 60_000;
/** How long who asks waits for it, when the last word does not say what they ask. */
const PATIENCE_MS = 2000;
let word: GlabWord = { hosts: new Set(), signedOut: new Set(), isSilent: true };
let heardAt = -Infinity;
let asking: Promise<GlabWord> | null = null;

/** Asks glab. That it is not there, or that nobody is signed in, is an answer: it has no login for any server. */
async function askGlab(fresh: boolean): Promise<GlabWord> {
  const listed = await glabHosts({ fresh });
  if (!listed.ok && listed.code !== 'glab-missing' && listed.code !== 'glab-auth') return { ...word, isSilent: true };
  const logins = listed.ok ? listed.hosts : [];
  const hosts = knownHosts(logins);
  const named = [...logins.map(({ host }) => host), ...word.hosts, ...word.signedOut];
  return { hosts, signedOut: new Set(named.filter((host) => !hosts.has(host))), isSilent: false };
}

/** The last thing glab said, without asking. */
export const lastGlabWord = (): GlabWord => word;

/** Asks glab now. No answer does not take the place of the last one. */
async function hearGlab(fresh = false): Promise<GlabWord> {
  const mine = askGlab(fresh);
  asking = mine;
  try {
    const heard = await mine;
    // A later question, asked after a login, knows better.
    if (asking === mine) {
      word = heard;
      heardAt = Date.now();
    }
    return heard;
  } finally {
    if (asking === mine) asking = null;
  }
}

/** The last word, in a while. */
const lastWordIn = (ms: number): Promise<GlabWord> =>
  new Promise((resolve) => {
    setTimeout(() => {
      resolve(word);
    }, ms).unref();
  });

export interface GlabQuestion {
  /** The user has just signed in to a server: only a new answer will do. */
  fresh?: boolean;
  /** The servers it is about. */
  about?: readonly string[];
  /** How long to wait for a new answer, when the last one has no login for one of those. */
  patience?: number;
}

/** Whether the last word still holds: not when the clock was set back, or it would hold until that time comes again. */
const isRecent = (isTold: boolean): boolean => Math.abs(Date.now() - heardAt) < (isTold && !word.isSilent ? TRUSTED_MS : OPEN_MS);

/** The new word: the one that is being asked for, or else one asked for now. */
const nextWord = (): Promise<GlabWord> => asking ?? hearGlab();

/**
 * glab's word, asked again when it is old. Nobody waits for a slow one longer than needed: where the last word has a login
 * for every server asked about it is given at once, and else after `patience`; the new one is for who asks next.
 */
export async function glabWord({ fresh = false, about = [], patience = PATIENCE_MS }: GlabQuestion = {}): Promise<GlabWord> {
  if (fresh) return hearGlab(true);
  const isTold = about.every((host) => word.hosts.has(host));
  if (isRecent(isTold)) return word;
  const next = nextWord();
  return about.length && isTold ? word : Promise.race([next, lastWordIn(patience)]);
}

/** The services and the hosts of one folder's remotes, by their names alone. A remote on GitHub's host that names no repository is passed over. */
export async function readForges(path: string): Promise<RepoForges> {
  const forges: RepoForges = { path, github: false, gitlab: false, otherHosts: [] };
  for (const { url } of await git.remoteList(path)) {
    if (isGitHubHost(parseGitHubRemote(url)?.host)) {
      forges.github = true;
      continue;
    }
    const host = parseGitLabRemote(url)?.host;
    if (!host || isGitHubHost(host)) continue;
    if (isGitLabHost(host)) forges.gitlab = true;
    else if (!forges.otherHosts.includes(host)) forges.otherHosts.push(host);
  }
  return forges;
}

/** The same, once glab has said which of the other hosts are GitLab servers. */
export function withTrusted(forges: RepoForges, hosts: ReadonlySet<string>): RepoForges {
  const otherHosts = forges.otherHosts.filter((host) => !hosts.has(host));
  return { ...forges, gitlab: forges.gitlab || otherHosts.length < forges.otherHosts.length, otherHosts };
}

/**
 * The services of each folder, in their order. `fresh` asks glab again: the user has just signed in to a server. With
 * `isAsking` glab has not said all of it yet: a repository on neither service may be on GitLab, and it is to be asked again.
 */
export async function projectForges(folders: readonly string[], { fresh = false }: { fresh?: boolean } = {}): Promise<{ ok: true; repositories: RepoForges[]; isAsking?: true }> {
  const read = await Promise.all(folders.map(readForges));
  const about = [...new Set(read.flatMap(({ otherHosts }) => otherHosts))];
  if (!about.length) return { ok: true, repositories: read };
  const { hosts } = await glabWord({ fresh, about });
  const repositories = read.map((forges) => withTrusted(forges, hosts));
  const isOpen = asking !== null && repositories.some(({ otherHosts }) => otherHosts.length);
  return { ok: true, repositories, ...(isOpen && { isAsking: true }) };
}
