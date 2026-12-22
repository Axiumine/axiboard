// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What turning the queue on writes in a repository, and what turning it off takes back. The .mq.toml is not committed:
// it is kept out of git through info/exclude, so the main checkout stays clean and nobody commits it by chance. The
// queue reads it from the main checkout until the target branch has one of its own.

import fs from 'fs';
import path from 'path';
import { effectiveCheck } from '../factory/folder-detect';
import { QueueError } from './engine';
import { gateCommand, INTEGRATION_BRANCH, renderConfig } from './config-file';
import { installGuards, removeGuards } from './guards';
import type { GuardDeps } from './guards';
import type { Repository } from './repositories';
import type { Landing, Strategy, Written } from './settings';
import type { RunGit } from './worktree-git';

export interface SetupChoice {
  landing: Landing;
  strategy: Strategy;
  /** The check set for this repository; '' to find it in its files. */
  checkCommand: string;
}

const CONFIG = '.mq.toml';
const EXCLUDE_LINE = `/${CONFIG}`;

const read = (file: string): string | null => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null);

async function must(git: RunGit, root: string, args: string[]): Promise<void> {
  const { code, stderr } = await git(args, root);
  if (code !== 0) throw new QueueError('failed', `git ${args[0]} failed: ${stderr.trim().slice(0, 500)}`);
}

/** The default branch of origin, as its HEAD says it. */
async function defaultBranch(git: RunGit, root: string): Promise<string> {
  const { code, stdout } = await git(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], root);
  return code === 0 ? stdout.trim().replace(/^origin\//, '') : 'main';
}

/** The branch the integration mode lands on, made on origin from the default branch when it is not there. */
async function ensureIntegrationBranch(git: RunGit, root: string): Promise<void> {
  await must(git, root, ['fetch', '--quiet', 'origin']);
  const ref = `refs/heads/${INTEGRATION_BRANCH}`;
  const there = await git(['ls-remote', '--exit-code', 'origin', ref], root);
  if (there.code !== 0) await must(git, root, ['push', '--quiet', 'origin', `refs/remotes/origin/${await defaultBranch(git, root)}:${ref}`]);
  await must(git, root, ['fetch', '--quiet', 'origin', `+${ref}:refs/remotes/origin/${INTEGRATION_BRANCH}`]);
}

const NO_CHECK = 'No command that checks this repository was found. Set one first: the queue is only as good as its check.';
const CHERRY_PICK = 'With cherry-pick, a commit that solves a conflict with a merge cannot land: it is refused as a conflict again.';

/** The .mq.toml the repository has already: in the main checkout, or committed on the target branch. */
async function existingConfig(git: RunGit, root: string, target: string): Promise<string | null> {
  const local = read(path.join(root, CONFIG));
  if (local !== null) return local;
  const { code, stdout } = await git(['cat-file', 'blob', `refs/remotes/origin/${target}:${CONFIG}`], root);
  return code === 0 ? stdout : null;
}

/** Adds the line to info/exclude unless git ignores the file already; says whether it did. */
async function exclude(git: RunGit, { root, commonDir }: Repository): Promise<boolean> {
  if ((await git(['check-ignore', '--quiet', CONFIG], root)).code === 0) return false;
  const file = path.join(commonDir, 'info', 'exclude');
  const content = read(file) ?? '';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${content}${content && !content.endsWith('\n') ? '\n' : ''}${EXCLUDE_LINE}\n`);
  return true;
}

function ownConfigWarnings(found: string, wanted: string): string[] {
  if (found === wanted) return [];
  const drains = found.split('\n').some(line => line.replaceAll(' ', '').startsWith('auto_drain=true')) ? ['It has auto_drain on: a commit that is sent may start checks beside the ones Axiboard runs.'] : [];
  return ['This repository has its own .mq.toml, which is used as it is: the landing mode and the strategy chosen here do not apply.', ...drains];
}

async function writeConfig(git: RunGit, repository: Repository, choice: SetupChoice): Promise<{ config: string | null; exclude: boolean; warnings: string[] }> {
  const { root } = repository;
  const { command } = effectiveCheck(choice.checkCommand, root);
  const wanted = renderConfig({ ...choice, gate: gateCommand(root, command) });
  const target = choice.landing === 'integration' ? INTEGRATION_BRANCH : await defaultBranch(git, root);
  const found = await existingConfig(git, root, target);
  if (found !== null) return { config: null, exclude: false, warnings: ownConfigWarnings(found, wanted) };
  if (!command) throw new QueueError('not-configured', NO_CHECK);
  fs.writeFileSync(path.join(root, CONFIG), wanted);
  return { config: wanted, exclude: await exclude(git, repository), warnings: [] };
}

/** Sets the repository up; `written` is what to take back when the queue is turned off. */
export async function setUp(deps: GuardDeps, repository: Repository, choice: SetupChoice): Promise<{ written: Written; warnings: string[] }> {
  const { git } = deps;
  if (choice.landing === 'integration') {
    // Nothing goes to origin for a repository the queue cannot be set up for.
    const { root } = repository;
    const checked = effectiveCheck(choice.checkCommand, root).command || await existingConfig(git, root, await defaultBranch(git, root)) !== null;
    if (!checked) throw new QueueError('not-configured', NO_CHECK);
    await ensureIntegrationBranch(git, root);
  }
  const { config, exclude: excluded, warnings } = await writeConfig(git, repository, choice);
  const { hooks, warning } = await installGuards(deps, repository);
  const extra = [warning, choice.strategy === 'cherry-pick' ? CHERRY_PICK : null].filter(text => text !== null);
  return { written: { config, exclude: excluded, hooks }, warnings: [...warnings, ...extra] };
}

/** The file goes only when it is as it was written and not committed; its line in info/exclude goes with it. */
async function removeConfig(git: RunGit, { root, commonDir }: Repository, { config, exclude: excluded }: Written): Promise<void> {
  const file = path.join(root, CONFIG);
  const content = read(file);
  const tracked = (await git(['ls-files', '--error-unmatch', CONFIG], root)).code === 0;
  if (content !== null && !tracked) {
    // An edited file stays, and stays out of git.
    if (content !== config) return;
    fs.unlinkSync(file);
  }
  const excludeFile = path.join(commonDir, 'info', 'exclude');
  const lines = excluded ? read(excludeFile) : null;
  if (lines !== null) fs.writeFileSync(excludeFile, lines.replace(`${EXCLUDE_LINE}\n`, ''));
}

export async function tearDown(git: RunGit, repository: Repository, written: Written): Promise<void> {
  if (written.config !== null) await removeConfig(git, repository, written);
  removeGuards(repository, written.hooks);
}
