// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// preflight.ts — what must be true before the software factory works on a folder, as a list the settings page shows:
// GitHub answers and lets us write, merge commits are allowed, the base branch is protected (or the user accepted the
// risk), a check command is set and Claude is installed. It also says how far the factory may go: a folder with no GitHub
// remote ends at a ready branch.
import { defaultFolderSettings } from '../../common/factory/settings';
import type { FactoryLevel, FactorySettings, FolderSettings } from '../../common/factory/types';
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
  findClaude(): string | null;
}

interface PreflightItem {
  key: string;
  ok: boolean;
  text: string;
}

interface PreflightResult {
  ok: boolean;
  local: boolean;
  maxLevel: FactoryLevel | null;
  repo: string | null;
  items: PreflightItem[];
}

const item = (key: string, ok: boolean, text: string): PreflightItem => ({ key, ok, text });

/** The folder's settings, the defaults for a folder with none. */
const folderOf = (input: PreflightInput): FolderSettings => ({ ...defaultFolderSettings(), ...input.settings.folders[input.folder] });

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

function checkItem(command: string): PreflightItem {
  return command.trim() === ''
    ? item('check', false, 'No check command is set for this folder: add the command that runs its tests, lint and build in the Factory settings.')
    : item('check', true, `The checks run with: ${command.trim()}`);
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
async function protectionOf(input: PreflightInput, github: Github, repo: string): Promise<{ entry: PreflightItem; maxLevel: FactoryLevel | null }> {
  const { baseBranch: base } = folderOf(input);
  let protectedBase: boolean;
  try {
    protectedBase = await github.baseProtection(repo, base);
  } catch (err) {
    return { entry: item('protection', false, `Not checked: gh could not read the protection of ${base} (${messageOf(err)}).`), maxLevel: null };
  }
  if (protectedBase) return { entry: item('protection', true, `${base} is protected: the factory can merge.`), maxLevel: 'merge' };
  if (input.settings.unprotectedConsentAt === undefined) {
    return { entry: item('protection', false, `${base} has no protection: confirm the risk in the Factory settings to let jobs go as far as a pull request.`), maxLevel: null };
  }
  return { entry: item('protection', true, `${base} has no protection: you accepted the risk, so jobs stop at a pull request.`), maxLevel: 'pr' };
}

async function githubPreflight(input: PreflightInput, deps: PreflightDeps, repo: string): Promise<PreflightResult> {
  const meta = await metaItems(deps.github, repo);
  const { entry, maxLevel } = await protectionOf(input, deps.github, repo);
  const check = checkItem(folderOf(input).checkCommand);
  const items = [...meta, entry, check, claudeItem(deps.findClaude())];
  return { ok: maxLevel !== null && items.every((one) => one.ok), local: false, maxLevel, repo, items };
}

function localPreflight(input: PreflightInput, deps: PreflightDeps): PreflightResult {
  const check = checkItem(folderOf(input).checkCommand);
  const items = [item('remote', true, 'This folder has no GitHub remote: a job ends at a branch ready to merge.'), check, claudeItem(deps.findClaude())];
  return { ok: items.every((one) => one.ok), local: true, maxLevel: 'pr', repo: null, items };
}

export async function preflight(input: PreflightInput, deps: PreflightDeps): Promise<PreflightResult> {
  const repo = await deps.repoOf(input.folder);
  return repo === null ? localPreflight(input, deps) : githubPreflight(input, deps, repo);
}
