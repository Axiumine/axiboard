// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// preflight.ts — what must be true before the software factory works on a folder, as a list the settings page shows:
// GitHub answers and lets us write, merge commits are allowed, the base branch is protected (or the user accepted the
// risk), commits can be signed without a prompt, a check command is set and Claude is installed, and, as a note that never
// blocks, whether the latest commit of the base has a failing check. It also says how far the factory may go: a folder with
// no GitHub remote ends at a ready branch, and Axiboard's own repository never goes past a pull request in this version.
import type { FactoryLevel, FactorySettings, FolderView } from '../../common/factory/types';
import { resolveFolder } from './folder-detect';
import type { createGithub } from './github';

type Github = ReturnType<typeof createGithub>;

interface PreflightInput {
  projectId: string;
  folder: string;
  settings: FactorySettings;
}

interface PreflightDeps {
  github: Github;
  /** owner/repo of the folder's origin, null without a GitHub remote. */
  repoOf(folder: string): Promise<string | null>;
  /** The base branch git says the repository has (git-branch.ts defaultBranch), for a folder that sets none. */
  defaultBranch(folder: string): Promise<string>;
  findClaude(): string | null;
  /** Whether a commit in the folder can be signed with no prompt (true too when signing is off, or when it cannot be told). */
  canSign(folder: string): Promise<boolean>;
  /** owner/repo of Axiboard itself, null when unknown. */
  ownRepo: string | null;
}

interface PreflightItem {
  key: string;
  ok: boolean;
  text: string;
  /** False for a note: it does not hold the folder back when it is not ok. */
  blocking?: boolean;
}

export interface PreflightResult {
  ok: boolean;
  local: boolean;
  maxLevel: FactoryLevel | null;
  repo: string | null;
  items: PreflightItem[];
}

const item = (key: string, ok: boolean, text: string): PreflightItem => ({ key, ok, text });
const note = (key: string, ok: boolean, text: string): PreflightItem => ({ key, ok, text, blocking: false });
/** Whether the items let the folder go on: every one that blocks is ok. */
const allClear = (items: PreflightItem[]): boolean => items.every((one) => one.ok || one.blocking === false);

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

function checkItem({ checkCommand, checkAuto }: FolderView): PreflightItem {
  if (checkCommand === '') {
    return item('check', false, 'No check command was found in this folder and none is set: add the command that runs its tests, lint and build in the Factory settings.');
  }
  return item('check', true, `The checks run with: ${checkCommand}${checkAuto ? ' (found in the repository)' : ''}`);
}

function claudeItem(path: string | null): PreflightItem {
  return path === null ? item('claude', false, 'The claude command was not found: install Claude Code.') : item('claude', true, `Claude Code found at ${path}.`);
}

/** The write access and the merge commits of the repository, from one gh answer. */
async function metaItems(github: Github, repo: string): Promise<PreflightItem[]> {
  try {
    const meta = await github.repoMeta(repo);
    return [
      item('gh', true, `gh can read ${meta.nameWithOwner}.`),
      meta.canWrite ? item('write', true, 'You can write to the repository.') : item('write', false, 'You cannot write to the repository: the factory pushes branches and opens pull requests.'),
      meta.mergeCommitAllowed ? item('merge-commits', true, 'The repository allows merge commits.') : item('merge-commits', false, 'The repository does not allow merge commits: turn them on, the factory merges with a merge commit.'),
    ];
  } catch (err) {
    const why = `Not checked: gh did not answer (${messageOf(err)}).`;
    return [item('gh', false, `gh could not read ${repo}: ${messageOf(err)}`), item('write', false, why), item('merge-commits', false, why)];
  }
}

/** The protection of the base branch, and the level it allows. */
async function protectionOf(input: PreflightInput, github: Github, repo: string, base: string): Promise<{ entry: PreflightItem; maxLevel: FactoryLevel | null }> {
  let protectedBase: boolean | null;
  try {
    protectedBase = await github.baseProtection(repo, base);
  } catch (err) {
    return { entry: item('protection', false, `Not checked: gh could not read the protection of ${base} (${messageOf(err)}).`), maxLevel: null };
  }
  if (protectedBase === true) return { entry: item('protection', true, `${base} requires pull requests: the factory can merge.`), maxLevel: 'merge' };
  // null: GitHub offers no protection to this repository on its plan (a private one on a free plan), so none can be set.
  const has = protectedBase === null ? `${base} cannot be protected on this GitHub plan (branch protection needs a paid plan or a public repository)` : `${base} has no protection`;
  if (input.settings.unprotectedConsentAt === undefined) {
    return { entry: item('protection', false, `${has}: confirm the risk in the Factory settings to let jobs go as far as a pull request.`), maxLevel: null };
  }
  return { entry: item('protection', true, `${has}: you accepted the risk, so jobs stop at a pull request.`), maxLevel: 'pr' };
}

async function signingItem(folder: string, deps: PreflightDeps): Promise<PreflightItem> {
  try {
    return (await deps.canSign(folder))
      ? item('signing', true, 'Commit signing is off, or it works without a prompt as far as the factory can tell.')
      : item('signing', false, 'Commits are signed here, but the key asks for a passphrase or is not loaded: unlock it (ssh-add, or your GPG agent) so the factory can commit.');
  } catch (err) {
    return item('signing', false, `Not checked: the signing key could not be tried (${messageOf(err)}).`);
  }
}

/** A failing check on the latest commit of the base is worth knowing, and never stops a job. */
async function baseChecksItem(github: Github, repo: string, base: string): Promise<PreflightItem> {
  try {
    const failing = await github.failingChecks(repo, base);
    return failing.length === 0
      ? note('base-checks', true, `The latest commit of ${base} has no failing check.`)
      : note('base-checks', false, `The latest commit of ${base} has failing checks (${failing.join(', ')}): jobs start from a base that is already red.`);
  } catch (err) {
    return note('base-checks', false, `Not checked: gh could not read the checks of ${base} (${messageOf(err)}).`);
  }
}

/** The last two parts of `host/owner/repo` or `owner/repo`, lower case: what two names of one repository share. */
const nameOf = (repo: string): string => repo.split('/').slice(-2).join('/').toLowerCase();

/** The cap of Axiboard's own repository: it never merges alone in this version. */
function ownRepoCap(repo: string, own: string | null, maxLevel: FactoryLevel | null): { entries: PreflightItem[]; maxLevel: FactoryLevel | null } {
  if (own === null || nameOf(repo) !== nameOf(own)) return { entries: [], maxLevel };
  return {
    entries: [item('own-repo', true, "Merging alone is off for Axiboard's own repository in this version.")],
    maxLevel: maxLevel === 'merge' ? 'pr' : maxLevel,
  };
}

async function githubPreflight(input: PreflightInput, deps: PreflightDeps, repo: string, folder: FolderView): Promise<PreflightResult> {
  const { baseBranch } = folder;
  const meta = await metaItems(deps.github, repo);
  const protection = await protectionOf(input, deps.github, repo, baseBranch);
  const own = ownRepoCap(repo, deps.ownRepo, protection.maxLevel);
  const check = checkItem(folder);
  const signing = await signingItem(input.folder, deps);
  const baseChecks = await baseChecksItem(deps.github, repo, baseBranch);
  const items = [...meta, protection.entry, ...own.entries, signing, baseChecks, check, claudeItem(deps.findClaude())];
  return { ok: own.maxLevel !== null && allClear(items), local: false, maxLevel: own.maxLevel, repo, items };
}

async function localPreflight(input: PreflightInput, deps: PreflightDeps, folder: FolderView): Promise<PreflightResult> {
  const check = checkItem(folder);
  const signing = await signingItem(input.folder, deps);
  const items = [item('remote', true, 'This folder has no GitHub remote: a job ends at a branch ready to merge.'), signing, check, claudeItem(deps.findClaude())];
  return { ok: allClear(items), local: true, maxLevel: 'pr', repo: null, items };
}

export async function preflight(input: PreflightInput, deps: PreflightDeps): Promise<PreflightResult> {
  const repo = await deps.repoOf(input.folder);
  // The base branch and the check command of the folder: what is set, else what its repository says.
  const folder = await resolveFolder(input.folder, input.settings.folders[input.folder], (dir) => deps.defaultBranch(dir));
  return repo === null ? localPreflight(input, deps, folder) : githubPreflight(input, deps, repo, folder);
}
