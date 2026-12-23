// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The repositories of a project, each once: its folder, when that is one, and its attached folders. Two folders of one
// repository, such as a clone and its worktree, are one entry, so that nothing of it is read or counted twice.
//
// Which service a folder is on comes from its remotes, as for the Git tab (repo-forges.ts), and there the repository is
// what its remote names: two clones of it have the same pull requests. For Git and Mercurial it is the store the
// checkouts share; the checkouts of Git can also be asked for, each by itself.
//
// The folders under git are those of the Git tab, by the paths its handlers take.
//
// Each folder is looked at by itself (folder-look.ts). One that is not there, that cannot be opened, that git cannot read
// or that does not answer is given too, marked, as the repositories it had when it was last read: it must not look like a
// folder without any. So is one on a server that only glab can tell to be GitLab's, while glab does not say.
import path from 'node:path';
import { codeOf } from '../../common/unknown-values';
import * as git from '../git';
import { parseGitLabRemote, resolveProject } from '../gitlab/remote';
import { hgFolders } from '../hg-folders';
import { realOf, sharedSource } from '../hg-share-repo';
import { hgRootOf } from '../hg-status';
import { checkoutOf, type Checkout } from '../other-checkouts';
import { isGitHubHost, resolveRepo } from '../pull-requests';
import { realOrResolved } from '../real-path';
import { glabWord, lastGlabWord, readForges, withTrusted, type GlabWord, type RepoForges } from '../repo-forges';
import { isHgRoot } from '../vcs-detect';
import { FOLDER_MS, hasEntry, holderOf, look, whyClosed, type Looked } from './folder-look';
import { SourceError, type OverviewProject, type OverviewRepo, type RepoService } from './reading';
import { startTimeLimit } from './time-limit';

export const GIT_MISSING = 'Git is not installed on this computer, or not on its PATH.';

/** How long the repositories found hold, unless the project's folders change first. */
const KEPT_MS = 60_000;

/** A repository found in a folder. */
interface Found extends OverviewRepo {
  /** The name to tell it from another repository with the same `name`. */
  fullName: string;
  /** A second checkout: a worktree, or a share. */
  isExtra: boolean;
  /** The folder of the checkout, for git's. */
  top?: string;
  /** Null outside the services, and for a folder nobody knows the service of. */
  service: 'github' | 'gitlab' | null;
}

/** Why something of a folder is missing from what was found: of all of it or, with a `service`, only what may be there. */
interface Unread { message: string; service: 'gitlab' | null }

/** What the look at one folder came to. */
interface Search { folder: string; found: Found[]; unread?: Unread }

/** A folder to look at. The project's own counts only with a repository of its own, an attached one also inside another. */
interface Target { folder: string; isOwn: boolean }

export type ReposOf = (project: OverviewProject, service: RepoService) => Promise<OverviewRepo[]>;

/** The project's folders, as one text to tell whether they changed. */
export const foldersOf = ({ root, folders }: OverviewProject): string => JSON.stringify([root, ...folders]);

/** What the look needs of the app. */
interface ReposDeps {
  now: () => number;
  /** The folders of the Git tab (projects.ts, projectGitFolders), in its order. */
  gitFolders: () => string[];
}

/**
 * The folders of a list to look into, by their paths there. The project's own is always looked at: without a look, one
 * that cannot be opened is no different from one that is no repository.
 */
function targetsOf({ root, folders }: OverviewProject, listed: readonly string[]): Target[] {
  const targets = listed.map(folder => ({ folder, isOwn: !folders.includes(folder) }));
  const real = realOrResolved(root);
  return listed.some(folder => realOrResolved(folder) === real) ? targets : [{ folder: root, isOwn: true }, ...targets];
}

/** The same list for Mercurial: the project's folder, when it is a repository, before the others. */
function hgTargets(project: OverviewProject): Target[] {
  const { root, folders } = project;
  const real = realOrResolved(root);
  const twin = isHgRoot(root) ? folders.find(folder => realOrResolved(folder) === real) : undefined;
  return targetsOf(project, twin === undefined ? folders : [twin, ...folders.filter(folder => folder !== twin)]);
}

const unreadable = (folder: string): SourceError => new SourceError(`Git could not read the folder ${path.basename(folder)}.`);

/** Asks git about a folder that is there and can be opened. */
async function askGit(folder: string): Promise<void> {
  try {
    await git.gitCommonDir(folder);
  } catch (error) {
    throw codeOf(error) === 'ENOENT' ? new SourceError(GIT_MISSING) : unreadable(folder);
  }
}

/** Whether it is a repository by its files, a bare one too: then git must be able to read it. */
const isRepository = async (folder: string, holder: string | null): Promise<boolean> =>
  holder !== null || (await hasEntry(folder, 'HEAD') && await hasEntry(folder, 'objects'));

/** The remotes' services. Git lists no remote both where there is none and where it cannot read, so then it is asked which. */
async function forgesIn({ folder, isOwn }: Target): Promise<RepoForges> {
  const holder = await holderOf(realOrResolved(folder), '.git', isOwn);
  if (isOwn && holder === null) return { path: folder, github: false, gitlab: false, otherHosts: [] };
  const forges = await readForges(folder);
  const isEmpty = !forges.github && !forges.gitlab && !forges.otherHosts.length;
  if (isEmpty && await isRepository(folder, holder)) await askGit(folder);
  return forges;
}

/** A repository on a service, by what its remote names. */
function onService(folder: string, service: 'github' | 'gitlab', { host, slug }: { host: string; slug: string }): Found {
  return {
    path: folder, name: slug.slice(slug.lastIndexOf('/') + 1), fullName: slug, key: `${host}/${slug}`.toLowerCase(), service,
    isExtra: checkoutOf(realOrResolved(folder))?.linked ?? false,
  };
}

async function onGitHub(folder: string): Promise<Found> {
  const repo = await resolveRepo(folder);
  if (!repo) throw unreadable(folder);
  return onService(folder, 'github', { host: repo.host, slug: `${repo.owner}/${repo.repo}` });
}

/** `otherHosts` are the hosts nobody knows to be GitLab's: the folder's others are, besides GitHub's. */
async function onGitLab({ path: folder, otherHosts }: RepoForges): Promise<Found> {
  const hosts = (await git.remoteList(folder)).flatMap(({ url }) => parseGitLabRemote(url)?.host ?? []);
  const trusted = new Set(hosts.filter(host => !isGitHubHost(host) && !otherHosts.includes(host)));
  const { target } = await resolveProject(folder, { trusted });
  if (!target) throw unreadable(folder);
  return onService(folder, 'gitlab', { host: target.host, slug: target.path });
}

const onServices = async (forges: RepoForges): Promise<Found[]> =>
  [...(forges.github ? [await onGitHub(forges.path)] : []), ...(forges.gitlab ? [await onGitLab(forges)] : [])];

/** glab's word on the servers it knows; when it takes too long, what it said before. */
async function toldByGlab(): Promise<GlabWord> {
  const limit = startTimeLimit(FOLDER_MS, 'glab did not answer.');
  try {
    return await limit.within(() => glabWord());
  } catch {
    return { ...lastGlabWord(), isSilent: true };
  } finally {
    limit.end();
  }
}

/** Why a repository on one of these hosts, which are not known to be GitLab's, may be missing; null when none is. */
function untold(otherHosts: readonly string[], { signedOut, isSilent }: GlabWord): string | null {
  const left = otherHosts.find(host => signedOut.has(host));
  if (left !== undefined) return `glab is not signed in to ${left}.`;
  return isSilent && otherHosts.length ? `glab did not say whether ${otherHosts.join(' or ')} is a GitLab server.` : null;
}

/** All of a folder, or nothing of it. */
const searchOf = (one: Looked<Found[]>): Search =>
  ('found' in one ? one : { folder: one.folder, found: [], unread: { message: one.unread, service: null } });

async function lookOnServices(targets: readonly Target[]): Promise<Search[]> {
  const read = await Promise.all(targets.map(target => look(target.folder, () => forgesIn(target))));
  const isGlabNeeded = read.some(one => 'found' in one && one.found.otherHosts.length > 0);
  const word = isGlabNeeded ? await toldByGlab() : lastGlabWord();
  return Promise.all(read.map(async (one) => {
    if (!('found' in one)) return searchOf(one);
    const forges = withTrusted(one.found, word.hosts);
    const search = searchOf(await look(one.folder, () => onServices(forges)));
    const message = untold(forges.otherHosts, word);
    return search.unread || message === null ? search : { ...search, unread: { message, service: 'gitlab' } };
  }));
}

/** The folder of the main checkout: the one that holds `.git`, else (a bare repository, a submodule) the checkout's own. */
const mainFolder = ({ top, common }: Checkout): string => (path.basename(common) === '.git' ? path.dirname(common) : top);

async function inGit({ folder, isOwn }: Target): Promise<Found[]> {
  const real = realOrResolved(folder);
  const holder = await holderOf(real, '.git', isOwn);
  if (holder === null) return [];
  const checkout = checkoutOf(real);
  // An entry that cannot be read is passed over there, for a repository further up.
  if (checkout?.top !== holder) throw unreadable(folder);
  await askGit(folder);
  const main = mainFolder(checkout);
  return [{ path: folder, name: path.basename(main), fullName: main, key: checkout.common, isExtra: checkout.linked, top: checkout.top, service: null }];
}

/**
 * The folder itself when it is in a repository, else the repositories inside it (hg-folders.ts). A share whose source
 * cannot be read counts by its own folder: Mercurial says what is wrong when it is asked there.
 */
async function inMercurial({ folder, isOwn }: Target): Promise<Found[]> {
  await holderOf(path.resolve(folder), '.hg', isOwn);
  if (isOwn && !isHgRoot(folder)) return [];
  const listed = hgFolders({ getProject: id => ({ id }), listProjectFolders: () => [{ path: folder }] }, '');
  return listed.flatMap(({ path: dir }) => {
    const top = hgRootOf(dir);
    if (top === null) return [];
    const source = sharedSource(top);
    const main = source ?? realOf(top);
    return [{ path: dir, name: path.basename(main), fullName: main, key: main, isExtra: source !== null, service: null }];
  });
}

type Family = 'services' | 'git' | 'hg';

const eachIn = (targets: readonly Target[], work: (target: Target) => Promise<Found[]>): Promise<Search[]> =>
  Promise.all(targets.map(async target => searchOf(await look(target.folder, () => work(target)))));

function lookFor(family: Family, project: OverviewProject, { gitFolders }: ReposDeps): Promise<Search[]> {
  if (family === 'hg') return eachIn(hgTargets(project), inMercurial);
  const targets = targetsOf(project, gitFolders());
  return family === 'git' ? eachIn(targets, inGit) : lookOnServices(targets);
}

/** One that was read before one that was not, then a main checkout before a second one. */
const rankOf = ({ unread, isExtra }: Found): number => (unread ? 2 : 0) + (isExtra ? 1 : 0);

/** Each checkout once, called as its folder is: two of one repository have the repository's name in common. */
const asCheckouts = (found: readonly Found[]): Found[] =>
  found.map(repo => ({ ...repo, key: repo.top ?? repo.path, name: path.basename(repo.path), fullName: repo.path, isExtra: false }));

/** Each repository once, by its best folder, else by its first. */
function eachOnce(found: readonly Found[]): OverviewRepo[] {
  const chosen = new Map<string, Found>();
  for (const repo of found) {
    const before = chosen.get(repo.key);
    if (!before || rankOf(repo) < rankOf(before)) chosen.set(repo.key, repo);
  }
  const repos = [...chosen.values()];
  const isShared = (name: string): boolean => repos.filter(repo => repo.name === name).length > 1;
  return repos.map(({ path: folder, name, fullName, key, unread }) => ({ path: folder, name: isShared(name) ? fullName : name, key, ...(unread ? { unread } : {}) }));
}

/** A folder that may hold a repository, and nobody knows which. */
const unknownIn = (folder: string, { message, service }: Unread): Found =>
  ({ path: folder, name: path.basename(folder), fullName: folder, key: folder, isExtra: false, service, unread: { message, isKnown: false } });

/** Why a repository the folder had is not among those found, when it is not for being gone: null then. */
async function whyLost(repo: Found, { folder, unread }: Search): Promise<string | null> {
  if (unread) return unread.service === null || unread.service === repo.service ? unread.message : null;
  // One inside the folder: the search passes over what it cannot open.
  return repo.path === folder ? null : whyClosed(repo.path);
}

/** The repositories a folder had and that cannot be read now, marked. */
async function lostOf(search: Search, before: readonly Found[]): Promise<Found[]> {
  const gone = before.filter(({ key }) => !search.found.some(repo => repo.key === key));
  const marked = await Promise.all(gone.map(async (repo) => {
    const message = await whyLost(repo, search);
    return message === null ? [] : [{ ...repo, unread: { message, isKnown: true } }];
  }));
  return marked.flat();
}

/** Looks for the repositories of one project, and keeps what each folder had for when it cannot be read. */
function createSearch(deps: ReposDeps): (project: OverviewProject, family: Family) => Promise<Found[]> {
  const known: Record<Family, Map<string, Found[]>> = { services: new Map(), git: new Map(), hg: new Map() };

  async function settle(search: Search, had: Map<string, Found[]>): Promise<Found[]> {
    const { folder, found, unread } = search;
    const all = [...found, ...await lostOf(search, had.get(folder) ?? [])];
    had.set(folder, all);
    const isTold = !unread || all.some(({ service }) => unread.service === null || service === unread.service);
    return isTold ? all : [...all, unknownIn(folder, unread)];
  }

  return async (project, family) => (await Promise.all((await lookFor(family, project, deps)).map(one => settle(one, known[family])))).flat();
}

/**
 * Finds the repositories of one project and remembers them for a minute, while its folders stay the same. None found,
 * or a folder that could not be read, is not remembered.
 */
export function createRepos(deps: ReposDeps): ReposOf {
  const { now } = deps;
  const search = createSearch(deps);
  const kept = new Map<Family, { folders: string; at: number; found: Promise<Found[]> }>();

  function find(project: OverviewProject, family: Family): Promise<Found[]> {
    const folders = foldersOf(project);
    const before = kept.get(family);
    const age = before ? now() - before.at : -1;
    if (before?.folders === folders && age >= 0 && age < KEPT_MS) return before.found;
    const entry = { folders, at: now(), found: search(project, family) };
    kept.set(family, entry);
    const forget = (): void => { if (kept.get(family) === entry) kept.delete(family); };
    entry.found.then((found) => { if (!found.length || found.some(({ unread }) => unread)) forget(); }, forget);
    return entry.found;
  }

  return async (project, service) => {
    if (service === 'git' || service === 'hg') return eachOnce(await find(project, service));
    if (service === 'checkout') return eachOnce(asCheckouts(await find(project, 'git')));
    // A folder nobody knows the service of may be on either.
    return eachOnce((await find(project, 'services')).filter(repo => repo.service === service || repo.service === null));
  };
}
