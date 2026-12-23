// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The repositories of a project, each once: its folder, when that is one, and its attached folders. Two folders of one
// repository, such as a clone and its worktree, are one entry, so that nothing of it is read or counted twice.
//
// Which service a folder is on comes from the app's own answer (repo-forges.ts), and there the repository is what its
// remote names: two clones of it have the same pull requests. For Git and Mercurial it is the store the checkouts share.
import path from 'node:path';
import { fieldsOf } from '../../common/unknown-values';
import * as git from '../git';
import { parseGitLabRemote, resolveProject } from '../gitlab/remote';
import { hgFolders } from '../hg-folders';
import { realOf, sharedSource } from '../hg-share-repo';
import { hgRootOf } from '../hg-status';
import { checkoutOf, type Checkout } from '../other-checkouts';
import { isGitHubHost, resolveRepo } from '../pull-requests';
import { realOrResolved } from '../real-path';
import type { RepoForges } from '../repo-forges';
import { hasGitEntry } from '../repo-nested';
import { listIn, type OverviewProject, type OverviewRepo, type ReadTools, type RepoService } from './reading';

/** How long the repositories found hold, unless the project's folders change first. */
const KEPT_MS = 60_000;

/** A folder and the repository it is of. `isExtra` is a second checkout: a worktree, or a share. */
interface Found extends OverviewRepo {
  /** The name to tell it from another repository with the same `name`. */
  fullName: string;
  isExtra: boolean;
}

export type ReposOf = (project: OverviewProject, service: RepoService) => Promise<OverviewRepo[]>;

export interface ReposDeps {
  ask: ReadTools['ask'];
  now: () => number;
}

/** The project's folders, as one text to tell whether they changed. */
export const foldersOf = ({ root, folders }: OverviewProject): string => JSON.stringify([root, ...folders]);

/** A repository on a service, by what its remote names; when that cannot be read, by its checkout. */
function onService(folder: string, remote: { host: string; slug: string } | null): Found {
  const checkout = checkoutOf(realOrResolved(folder));
  const slug = remote?.slug ?? path.basename(folder);
  return {
    path: folder,
    name: slug.slice(slug.lastIndexOf('/') + 1),
    fullName: remote?.slug ?? folder,
    key: remote ? `${remote.host}/${slug}`.toLowerCase() : checkout?.common ?? folder,
    isExtra: checkout?.linked ?? false,
  };
}

async function onGitHub(folder: string): Promise<Found> {
  const repo = await resolveRepo(folder);
  return onService(folder, repo && { host: repo.host, slug: `${repo.owner}/${repo.repo}` });
}

/** `otherHosts` are the hosts nobody knows to be GitLab's: the folder's others are, besides GitHub's. */
async function onGitLab({ path: folder, otherHosts }: RepoForges): Promise<Found> {
  const hosts = (await git.remoteList(folder)).flatMap(({ url }) => parseGitLabRemote(url)?.host ?? []);
  const trusted = new Set(hosts.filter(host => !isGitHubHost(host) && !otherHosts.includes(host)));
  const { target } = await resolveProject(folder, { trusted });
  return onService(folder, target ? { host: target.host, slug: target.path } : null);
}

async function onForge(ask: ReadTools['ask'], projectId: string, service: 'github' | 'gitlab'): Promise<Found[]> {
  const answer = await ask<unknown>('get-project-forges', projectId);
  const repositories = listIn(fieldsOf(answer)['repositories'], 'the repositories of the project') as RepoForges[];
  const there = repositories.filter(repo => repo[service]);
  return Promise.all(there.map(repo => (service === 'github' ? onGitHub(repo.path) : onGitLab(repo))));
}

/** The folder of the main checkout: the one that holds `.git`, else (a bare repository, a submodule) the checkout's own. */
const mainFolder = ({ top, common }: Checkout): string => (path.basename(common) === '.git' ? path.dirname(common) : top);

function inGit({ root, folders }: OverviewProject): Found[] {
  return [...(hasGitEntry(root) ? [root] : []), ...folders].flatMap((folder) => {
    const checkout = checkoutOf(realOrResolved(folder));
    if (!checkout) return [];
    const main = mainFolder(checkout);
    return [{ path: folder, name: path.basename(main), fullName: main, key: checkout.common, isExtra: checkout.linked }];
  });
}

function inMercurial({ id, root, folders }: OverviewProject): Found[] {
  const listed = hgFolders({ getProject: () => ({ id, root }), listProjectFolders: () => folders.map(folder => ({ path: folder })) }, id);
  return listed.flatMap(({ path: folder }) => {
    const top = hgRootOf(folder);
    if (top === null) return [];
    const source = sharedSource(top);
    const main = source ?? realOf(top);
    return [{ path: folder, name: path.basename(main), fullName: main, key: main, isExtra: source !== null }];
  });
}

/** Each repository once, by its first folder that is not a second checkout, else by its first. */
function eachOnce(found: readonly Found[]): OverviewRepo[] {
  const chosen = new Map<string, Found>();
  for (const repo of found) {
    const before = chosen.get(repo.key);
    if (!before || (before.isExtra && !repo.isExtra)) chosen.set(repo.key, repo);
  }
  const repos = [...chosen.values()];
  const isShared = (name: string): boolean => repos.filter(repo => repo.name === name).length > 1;
  return repos.map(({ path: folder, name, fullName, key }) => ({ path: folder, name: isShared(name) ? fullName : name, key }));
}

async function find(ask: ReadTools['ask'], project: OverviewProject, service: RepoService): Promise<OverviewRepo[]> {
  if (service === 'git') return eachOnce(inGit(project));
  if (service === 'hg') return eachOnce(inMercurial(project));
  return eachOnce(await onForge(ask, project.id, service));
}

/**
 * Finds the repositories of one project and remembers them for a minute, while its folders stay the same. None found,
 * or a search that failed, is not remembered: a folder git could not read lists no remote either.
 */
export function createRepos({ ask, now }: ReposDeps): ReposOf {
  const kept = new Map<RepoService, { folders: string; at: number; repos: Promise<OverviewRepo[]> }>();

  return (project, service) => {
    const folders = foldersOf(project);
    const before = kept.get(service);
    const age = before ? now() - before.at : -1;
    if (before?.folders === folders && age >= 0 && age < KEPT_MS) return before.repos;
    const entry = { folders, at: now(), repos: find(ask, project, service) };
    kept.set(service, entry);
    const forget = (): void => { if (kept.get(service) === entry) kept.delete(service); };
    entry.repos.then((repos) => { if (!repos.length) forget(); }, forget);
    return entry.repos;
  };
}
