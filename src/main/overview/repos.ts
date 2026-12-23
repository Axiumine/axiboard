// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The repositories of a project, each once: its folder, when that is one, and its attached folders. Two folders of one
// repository, such as a clone and its worktree, are one entry, so that nothing of it is read or counted twice.
//
// Which service a folder is on comes from its remotes, as for the Git tab (repo-forges.ts), and there the repository is
// what its remote names: two clones of it have the same pull requests. For Git and Mercurial it is the store the
// checkouts share.
//
// Each folder is looked at by itself. One that is not there, that git cannot read or that does not answer is given too,
// marked, as the repositories it had when it was last read: it must not look like a folder without any.
import fs from 'node:fs';
import path from 'node:path';
import { codeOf, messageOf } from '../../common/unknown-values';
import * as git from '../git';
import { parseGitLabRemote, resolveProject } from '../gitlab/remote';
import { hgFolders } from '../hg-folders';
import { realOf, sharedSource } from '../hg-share-repo';
import { hgRootOf } from '../hg-status';
import { checkoutOf, type Checkout } from '../other-checkouts';
import { isGitHubHost, resolveRepo } from '../pull-requests';
import { realOrResolved } from '../real-path';
import { askedOfGlab, readForges, type RepoForges } from '../repo-forges';
import { hasGitEntry } from '../repo-nested';
import { isHgRoot } from '../vcs-detect';
import { SourceError, type OverviewProject, type OverviewRepo, type RepoService } from './reading';
import { startTimeLimit } from './time-limit';

/** How long the repositories found hold, unless the project's folders change first. */
const KEPT_MS = 60_000;
/** Well under git's own limit of a minute, which is as long as a whole source may take. */
const FOLDER_MS = 10_000;

/** A repository found in a folder. */
interface Found extends OverviewRepo {
  /** The name to tell it from another repository with the same `name`. */
  fullName: string;
  /** A second checkout: a worktree, or a share. */
  isExtra: boolean;
  /** Null outside the services, and for a folder nobody knows the service of. */
  service: 'github' | 'gitlab' | null;
}

/** What a look at a folder gave, or why it could not be read. */
type Looked<T> = { folder: string } & ({ found: T } | { unread: string });

export type ReposOf = (project: OverviewProject, service: RepoService) => Promise<OverviewRepo[]>;

/** The project's folders, as one text to tell whether they changed. */
export const foldersOf = ({ root, folders }: OverviewProject): string => JSON.stringify([root, ...folders]);

async function checkThere(folder: string): Promise<void> {
  try {
    await fs.promises.access(folder);
  } catch (error) {
    throw new SourceError(`The folder ${path.basename(folder)} ${codeOf(error) === 'ENOENT' ? 'is not there' : 'cannot be opened'}.`);
  }
}

/** One look at one folder: what goes wrong, or takes too long, is of that folder alone. */
async function look<T>(folder: string, work: () => T | Promise<T>): Promise<Looked<T>> {
  const limit = startTimeLimit(FOLDER_MS, `The folder ${path.basename(folder)} did not answer within ${FOLDER_MS / 1000} seconds.`);
  try {
    await limit.within(() => checkThere(folder));
    return { folder, found: await limit.within(async () => await work()) };
  } catch (error) {
    return { folder, unread: messageOf(error) };
  } finally {
    limit.end();
  }
}

/**
 * The project's folder first, when it is a repository or is not there to tell, then the attached ones: the list of the
 * Git tab (projects.ts, projectGitFolders), by the paths the app's handlers take.
 */
function foldersToRead({ root, folders }: OverviewProject, isRepo: (folder: string) => boolean): string[] {
  if (!isRepo(root) && fs.existsSync(root)) return [...folders];
  const real = realOrResolved(root);
  const first = folders.find(folder => realOrResolved(folder) === real) ?? root;
  return [first, ...folders.filter(folder => folder !== first)];
}

const unreadable = (folder: string): SourceError => new SourceError(`Git could not read the folder ${path.basename(folder)}.`);

/** The remotes' services. Git lists no remote both where there is none and where it cannot read, so then it is asked which. */
async function forgesIn(folder: string): Promise<RepoForges> {
  const forges = await readForges(folder);
  const isEmpty = !forges.github && !forges.gitlab && !forges.otherHosts.length;
  if (isEmpty && (hasGitEntry(folder) || checkoutOf(realOrResolved(folder)))) {
    await git.gitCommonDir(folder).catch(() => { throw unreadable(folder); });
  }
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

/** glab's word on the hosts it knows; when it does not answer they stay unknown, as they are without it. */
async function toldByGlab(read: readonly RepoForges[]): Promise<Map<string, RepoForges>> {
  const limit = startTimeLimit(FOLDER_MS, 'glab did not answer.');
  const told = await limit.within(() => askedOfGlab(read)).catch(() => read);
  limit.end();
  return new Map(told.map(forges => [forges.path, forges]));
}

async function lookOnServices(project: OverviewProject): Promise<Looked<Found[]>[]> {
  const read = await Promise.all(foldersToRead(project, hasGitEntry).map(folder => look(folder, () => forgesIn(folder))));
  const told = await toldByGlab(read.flatMap(one => ('found' in one ? [one.found] : [])));
  return Promise.all(read.map(async one => ('found' in one ? await look(one.folder, () => onServices(told.get(one.folder) ?? one.found)) : one)));
}

/** The folder of the main checkout: the one that holds `.git`, else (a bare repository, a submodule) the checkout's own. */
const mainFolder = ({ top, common }: Checkout): string => (path.basename(common) === '.git' ? path.dirname(common) : top);

function inGit(folder: string): Found[] {
  const checkout = checkoutOf(realOrResolved(folder));
  if (!checkout && hasGitEntry(folder)) throw unreadable(folder);
  if (!checkout) return [];
  const main = mainFolder(checkout);
  return [{ path: folder, name: path.basename(main), fullName: main, key: checkout.common, isExtra: checkout.linked, service: null }];
}

/** The folder itself when it is in a repository, else the repositories inside it (hg-folders.ts). */
function inMercurial(folder: string): Found[] {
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

const LOOKS: Record<Family, (project: OverviewProject) => Promise<Looked<Found[]>[]>> = {
  services: lookOnServices,
  git: project => Promise.all(foldersToRead(project, hasGitEntry).map(folder => look(folder, () => inGit(folder)))),
  hg: project => Promise.all(foldersToRead(project, isHgRoot).map(folder => look(folder, () => inMercurial(folder)))),
};

/** One that was read before one that was not, then a main checkout before a second one. */
const rankOf = ({ unread, isExtra }: Found): number => (unread ? 2 : 0) + (isExtra ? 1 : 0);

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

/** The repositories a folder that cannot be read had the last time it was; the folder itself when it never was, or had none. */
function unreadOf(folder: string, message: string, before: readonly Found[]): Found[] {
  if (before.length) return before.map(repo => ({ ...repo, unread: { message, isKnown: true } }));
  return [{ path: folder, name: path.basename(folder), fullName: folder, key: folder, isExtra: false, service: null, unread: { message, isKnown: false } }];
}

/** Looks for the repositories of one project, and keeps what each folder had for when it cannot be read. */
function createSearch(): (project: OverviewProject, family: Family) => Promise<Found[]> {
  const known: Record<Family, Map<string, Found[]>> = { services: new Map(), git: new Map(), hg: new Map() };

  return async (project, family) => (await LOOKS[family](project)).flatMap((one) => {
    const { folder } = one;
    if ('unread' in one) return unreadOf(folder, one.unread, known[family].get(folder) ?? []);
    known[family].set(folder, one.found);
    return one.found;
  });
}

/**
 * Finds the repositories of one project and remembers them for a minute, while its folders stay the same. None found,
 * or a folder that could not be read, is not remembered.
 */
export function createRepos({ now }: { now: () => number }): ReposOf {
  const search = createSearch();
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
    // A folder nobody knows the service of may be on either.
    return eachOnce((await find(project, 'services')).filter(repo => repo.service === service || repo.service === null));
  };
}
