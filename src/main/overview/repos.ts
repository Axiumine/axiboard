// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The repositories of a project, each once: its folder, when that is one, and its attached folders. Two folders of one
// repository, such as a clone and its worktree, are one entry, so that nothing of it is read or counted twice.
//
// Which service a folder is on comes from its remotes, as for the Git tab (repo-forges.ts), and there the repository is
// what its remote names: two clones of it have the same pull requests. For Git and Mercurial it is the store the
// checkouts share; the checkouts of Git can also be asked for, each by itself.
//
// The folders under git are those of the Git tab (projects.ts, projectGitFolders), by the paths its handlers take.
//
// Each folder is looked at by itself (folder-look.ts), and so is where it really is: one on a disk that hangs must not stop
// the app. One that is not there, that cannot be opened, that git cannot read or that does not answer is given too, marked,
// as the repositories it had when it was last read: it must not look like a folder without any. So is one on a server that
// only glab can tell to be GitLab's, while glab does not say.
import path from 'node:path';
import type { ChosenRemote } from '../../../shared/src/remote/dto-overview';
import { codeOf, present } from '../../common/unknown-values';
import * as git from '../git';
import { parseGitLabRemote, resolveProject } from '../gitlab/remote';
import { hgFolders } from '../hg-folders';
import { realOf, sharedSource } from '../hg-share-repo';
import { hgRootOf } from '../hg-status';
import { checkoutOf, type Checkout } from '../other-checkouts';
import { isGitHubHost, resolveRepo } from '../pull-requests';
import { realOrResolvedAsync, realpathAsync } from '../real-path';
import { hasGitEntry } from '../repo-nested';
import { glabWord, lastGlabWord, readForges, withTrusted, type GlabWord, type RepoForges } from '../repo-forges';
import { isHgRoot } from '../vcs-detect';
import { FOLDER_MS, hasEntry, holderOf, look, whyClosed, type Looked } from './folder-look';
import { SourceError, type OverviewProject, type OverviewRepo, type RepoService } from './reading';

export const GIT_MISSING = 'Git is not installed on this computer, or not on its PATH.';

/** How long the repositories found hold, unless the project's folders change first. */
const KEPT_MS = 60_000;
/** How long a folder that could not be read is left alone. The sources that are read together look at it once. */
const AGAIN_MS = 5000;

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
interface Unread {
  message: string;
  service: 'gitlab' | null;
  isGuess?: true;
}

/** What the look at one folder came to. */
interface Search {
  folder: string;
  found: Found[];
  unread?: Unread;
}

/** The same with what the folder had before; `isWhole` when nothing of it is missing. */
interface Settled {
  folder: string;
  repos: Found[];
  isWhole: boolean;
}

/**
 * A folder to look at, and where it really is. The project's own counts only with a repository of its own, an attached one
 * also inside another. With `unread` it could not be opened: it had its time, and is not looked at again.
 */
interface Target {
  folder: string;
  isOwn: boolean;
  real: string;
  unread?: string;
}

export type ReposOf = (project: OverviewProject, service: RepoService) => Promise<OverviewRepo[]>;

/** The project's folders, as one text to tell whether they changed. */
export const foldersOf = ({ root, folders }: OverviewProject): string => JSON.stringify([root, ...folders]);

/** What the look needs of the app. */
interface ReposDeps {
  now: () => number;
  /** The remotes the user chose for the project's repositories (remotes.ts). */
  chosenRemotes: () => readonly ChosenRemote[];
}

async function targetAt(folder: string, isOwn: boolean): Promise<Target> {
  const looked = await look(folder, () => realpathAsync(folder));
  return 'found' in looked ? { folder, isOwn, real: looked.found } : { folder, isOwn, real: path.resolve(folder), unread: looked.unread };
}

/**
 * The folders to look into. The project's own is always one: without a look, one that cannot be opened is no different
 * from one that is no repository. When it is attached too it is told by that path, and goes before the others where it is
 * a repository (`isRepo`).
 */
async function targetsOf({ root, folders }: OverviewProject, isRepo: (folder: string) => boolean): Promise<Target[]> {
  const [own, attached] = await Promise.all([targetAt(root, true), Promise.all(folders.map((folder) => targetAt(folder, false)))]);
  const twin = attached.find(({ real }) => real === own.real);
  if (!twin) return [own, ...attached];
  return twin.unread === undefined && isRepo(twin.real) ? [twin, ...attached.filter((target) => target !== twin)] : attached;
}

/** What `work` finds in a folder, unless it could not be opened a moment ago. */
const lookAt = async <T>({ folder, unread }: Target, work: () => Promise<T>): Promise<Looked<T>> => (unread === undefined ? look(folder, work) : { folder, unread });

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
const isRepository = async (folder: string, holder: string | null): Promise<boolean> => holder !== null || ((await hasEntry(folder, 'HEAD')) && (await hasEntry(folder, 'objects')));

/** The remotes' services. Git lists no remote both where there is none and where it cannot read, so then it is asked which. */
async function forgesIn({ folder, isOwn, real }: Target): Promise<RepoForges> {
  const holder = await holderOf(real, '.git', isOwn);
  if (isOwn && holder === null) return { path: folder, github: false, gitlab: false, otherHosts: [] };
  const forges = await readForges(folder);
  const isEmpty = !forges.github && !forges.gitlab && !forges.otherHosts.length;
  if (isEmpty && (await isRepository(folder, holder))) await askGit(folder);
  return forges;
}

/** What a remote names on a service, and the remotes there are. */
interface OnRemote {
  host: string;
  slug: string;
  remote: string;
  remotes: readonly { name: string; slug: string }[];
}

/** A repository on a service, by what its remote names. A remote can be marked for another repository than its own (`gh repo set-default`): its name would give the other one. */
async function onService(folder: string, service: 'github' | 'gitlab', { host, slug, remote, remotes }: OnRemote): Promise<Found> {
  const real = await realOrResolvedAsync(folder);
  const isItsOwn = remotes.some((one) => one.name === remote && one.slug === slug);
  return {
    path: folder,
    name: slug.slice(slug.lastIndexOf('/') + 1),
    fullName: slug,
    key: `${host}/${slug}`.toLowerCase(),
    service,
    on: { host, slug, ...(isItsOwn && { remote }) },
    isExtra: checkoutOf(real)?.linked ?? false,
  };
}

async function onGitHub(folder: string, chosen: string | null): Promise<Found> {
  const repo = await resolveRepo(folder, chosen);
  if (!repo) throw unreadable(folder);
  return onService(folder, 'github', { ...repo, slug: `${repo.owner}/${repo.repo}` });
}

/** `otherHosts` are the hosts nobody knows to be GitLab's: the folder's others are, besides GitHub's. */
async function onGitLab({ path: folder, otherHosts }: RepoForges, chosen: string | null): Promise<Found> {
  const hosts = (await git.remoteList(folder)).flatMap(({ url }) => parseGitLabRemote(url)?.host ?? []);
  const trusted = new Set(hosts.filter((host) => !isGitHubHost(host) && !otherHosts.includes(host)));
  const { target } = await resolveProject(folder, { trusted, remoteName: chosen });
  if (!target) throw unreadable(folder);
  return onService(folder, 'gitlab', { ...target, slug: target.path });
}

async function onServices(forges: RepoForges, choices: readonly ChosenRemote[]): Promise<Found[]> {
  const chosen = (service: ChosenRemote['service']): string | null => choices.find((one) => one.service === service && one.path === forges.path)?.remote ?? null;
  return [...(forges.github ? [await onGitHub(forges.path, chosen('github'))] : []), ...(forges.gitlab ? [await onGitLab(forges, chosen('gitlab'))] : [])];
}

/**
 * Why a repository on one of these hosts, which are not known to be GitLab's, may be missing; null when none is. A host
 * glab never named is a guess: nothing says that there is a repository to miss.
 */
function untold(otherHosts: readonly string[], { signedOut, isSilent }: GlabWord): Unread | null {
  const left = otherHosts.find((host) => signedOut.has(host));
  if (left !== undefined) return { message: `glab is not signed in to ${left}.`, service: 'gitlab' };
  if (!isSilent || !otherHosts.length) return null;
  return { message: `glab did not say whether ${otherHosts.join(' or ')} is a GitLab server.`, service: 'gitlab', isGuess: true };
}

/** All of a folder, or nothing of it. */
const searchOf = (one: Looked<Found[]>): Search => ('found' in one ? one : { folder: one.folder, found: [], unread: { message: one.unread, service: null } });

async function lookOnServices(targets: readonly Target[], choices: readonly ChosenRemote[]): Promise<Search[]> {
  const read = await Promise.all(targets.map((target) => lookAt(target, () => forgesIn(target))));
  const about = [...new Set(read.flatMap((one) => ('found' in one ? one.found.otherHosts : [])))];
  const word = about.length ? await glabWord({ about, patience: FOLDER_MS }) : lastGlabWord();
  return Promise.all(
    read.map(async (one) => {
      if (!('found' in one)) return searchOf(one);
      const forges = withTrusted(one.found, word.hosts);
      const search = searchOf(await look(one.folder, () => onServices(forges, choices)));
      const unread = untold(forges.otherHosts, word);
      return search.unread || !unread ? search : { ...search, unread };
    }),
  );
}

/** The folder of the main checkout: the one that holds `.git`, else (a bare repository, a submodule) the checkout's own. */
const mainFolder = ({ top, common }: Checkout): string => (path.basename(common) === '.git' ? path.dirname(common) : top);

async function inGit({ folder, isOwn, real }: Target): Promise<Found[]> {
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
  const listed = hgFolders({ getProject: (id) => ({ id }), listProjectFolders: () => [{ path: folder }] }, '');
  return listed.map(({ path: dir }) => {
    const top = present(hgRootOf(dir), 'repository of a listed folder');
    const source = sharedSource(top);
    const main = source ?? realOf(top);
    return { path: dir, name: path.basename(main), fullName: main, key: main, isExtra: source !== null, service: null };
  });
}

type Family = 'services' | 'git' | 'hg';

const eachIn = (targets: readonly Target[], work: (target: Target) => Promise<Found[]>): Promise<Search[]> => Promise.all(targets.map(async (target) => searchOf(await lookAt(target, () => work(target)))));

/** `isWanted` says which of the folders to look at. */
async function lookFor(family: Family, project: OverviewProject, { chosenRemotes }: ReposDeps, isWanted: (folder: string) => boolean): Promise<Search[]> {
  const targets = (await targetsOf(project, family === 'hg' ? isHgRoot : hasGitEntry)).filter(({ folder }) => isWanted(folder));
  if (family === 'hg') return eachIn(targets, inMercurial);
  return family === 'git' ? eachIn(targets, inGit) : lookOnServices(targets, chosenRemotes());
}

/** One that was read before one that was not, then a main checkout before a second one. */
const rankOf = ({ unread, isExtra }: Found): number => (unread ? 2 : 0) + (isExtra ? 1 : 0);

/** Each checkout once, called as its folder is: two of one repository have the repository's name in common. */
const asCheckouts = (found: readonly Found[]): Found[] => found.map((repo) => ({ ...repo, key: repo.top ?? repo.path, name: path.basename(repo.path), fullName: repo.path, isExtra: false }));

/** Each repository once, by its best folder, else by its first. */
function eachOnce(found: readonly Found[]): OverviewRepo[] {
  const chosen = new Map<string, Found>();
  for (const repo of found) {
    const before = chosen.get(repo.key);
    if (!before || rankOf(repo) < rankOf(before)) chosen.set(repo.key, repo);
  }
  const repos = [...chosen.values()];
  const isShared = (name: string): boolean => repos.filter((repo) => repo.name === name).length > 1;
  return repos.map(({ path: folder, name, fullName, key, on, unread }) => ({ path: folder, name: isShared(name) ? fullName : name, key, ...(on ? { on } : {}), ...(unread ? { unread } : {}) }));
}

/** A folder that may hold a repository, and nobody knows which. */
const unknownIn = (folder: string, { message, service, isGuess }: Unread): Found => ({ path: folder, name: path.basename(folder), fullName: folder, key: folder, isExtra: false, service, unread: { message, isKnown: false, ...(isGuess && { isGuess }) } });

/** Why a repository the folder had is not among those found, when it is not for being gone: null then. */
async function whyLost(repo: Found, { folder, unread }: Search): Promise<string | null> {
  if (unread) return unread.service === null || unread.service === repo.service ? unread.message : null;
  // One inside the folder: the search passes over what it cannot open.
  return repo.path === folder ? null : whyClosed(repo.path);
}

/** The repositories a folder had and that cannot be read now, marked. */
async function lostOf(search: Search, before: readonly Found[]): Promise<Found[]> {
  const gone = before.filter(({ key }) => !search.found.some((repo) => repo.key === key));
  const marked = await Promise.all(
    gone.map(async (repo) => {
      const message = await whyLost(repo, search);
      return message === null ? [] : [{ ...repo, unread: { message, isKnown: true } }];
    }),
  );
  return marked.flat();
}

type SearchFolders = (project: OverviewProject, family: Family, isWanted?: (folder: string) => boolean) => Promise<Settled[]>;

/** Looks for the repositories of one project, and keeps what each folder had for when it cannot be read. */
function createSearch(deps: ReposDeps): SearchFolders {
  const known: Record<Family, Map<string, Found[]>> = { services: new Map(), git: new Map(), hg: new Map() };

  async function settle(search: Search, had: Map<string, Found[]>): Promise<Settled> {
    const { folder, found, unread } = search;
    const all = [...found, ...(await lostOf(search, had.get(folder) ?? []))];
    had.set(folder, all);
    const isTold = !unread || all.some(({ service }) => unread.service === null || service === unread.service);
    return { folder, repos: isTold ? all : [...all, unknownIn(folder, unread)], isWhole: !unread && all.every((repo) => !repo.unread) };
  }

  return async (project, family, isWanted = () => true) => Promise.all((await lookFor(family, project, deps, isWanted)).map((one) => settle(one, known[family])));
}

/** What was found in the folders of a project, with the remotes chosen for them (`from`), and when they were last looked at: all of them, and those that could not be read. */
interface Kept {
  from: string;
  at: number;
  triedAt: number;
  settled: Promise<Settled[]>;
}

/**
 * Finds the repositories of one project and remembers them for a minute, while its folders and their remotes stay the same. Only a folder that
 * could not be read is looked at again before that. None found is not remembered, but for Mercurial: its repositories are
 * searched for in all that the folders hold, and that stops the app for a moment.
 */
export function createRepos(deps: ReposDeps): ReposOf {
  const { now } = deps;
  const search = createSearch(deps);
  const kept = new Map<Family, Kept>();

  const isWithin = (at: number, ms: number): boolean => now() - at >= 0 && now() - at < ms;

  async function tryAgain(settled: Promise<Settled[]>, project: OverviewProject, family: Family): Promise<Settled[]> {
    const before = await settled;
    const left = new Set(before.filter(({ isWhole }) => !isWhole).map(({ folder }) => folder));
    if (!left.size) return before;
    const again = new Map((await search(project, family, (folder) => left.has(folder))).map((one) => [one.folder, one]));
    return before.map((one) => again.get(one.folder) ?? one);
  }

  async function find(project: OverviewProject, family: Family): Promise<Found[]> {
    const from = JSON.stringify([foldersOf(project), deps.chosenRemotes()]);
    let entry = kept.get(family);
    if (entry?.from !== from || !isWithin(entry.at, KEPT_MS)) {
      const at = now();
      entry = { from, at, triedAt: at, settled: search(project, family) };
      kept.set(family, entry);
    } else if (!isWithin(entry.triedAt, AGAIN_MS)) {
      Object.assign(entry, { triedAt: now(), settled: tryAgain(entry.settled, project, family) });
    }
    const mine = entry;
    const forget = (): void => {
      if (kept.get(family) === mine) kept.delete(family);
    };
    try {
      const found = (await mine.settled).flatMap(({ repos }) => repos);
      if (!found.length && family !== 'hg') forget();
      return found;
    } catch (error) {
      forget();
      throw error;
    }
  }

  return async (project, service) => {
    if (service === 'git' || service === 'hg') return eachOnce(await find(project, service));
    if (service === 'checkout') return eachOnce(asCheckouts(await find(project, 'git')));
    // A folder nobody knows the service of may be on either.
    return eachOnce((await find(project, 'services')).filter((repo) => repo.service === service || repo.service === null));
  };
}
