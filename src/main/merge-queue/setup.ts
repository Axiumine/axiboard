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
import { queueConfigOf } from './own-config';
import type { QueueConfig } from './own-config';
import type { Repository } from './repositories';
import type { EngineKind, Landing, Strategy, Written } from './settings';
import { autoTarget, defaultBranch } from './target';
import type { RunGit } from './worktree-git';

export interface SetupChoice {
  landing: Landing;
  strategy: Strategy;
  /** The check set for this repository; '' to find it in its files. */
  checkCommand: string;
  /** The .mq.toml files Axiboard wrote for the projects that share the repository: written anew, not taken as its own. */
  ours: string[];
  /** The engine the queue runs on, git-mq when left out. */
  engine?: EngineKind;
  /** The system whose shell the check is written for. */
  platform?: string;
}

const CONFIG = '.mq.toml';
const EXCLUDE_LINE = `/${CONFIG}`;

const read = (file: string): string | null => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null);

async function must(git: RunGit, root: string, args: string[]): Promise<void> {
  const { code, stderr } = await git(args, root);
  if (code !== 0) throw new QueueError('failed', `git ${args[0]} failed: ${stderr.trim().slice(0, 500)}`);
}

const ref = (branch: string): string => `refs/remotes/origin/${branch}`;

/** The branch the integration mode lands on, made on origin from the default branch when it is not there. */
async function ensureIntegrationBranch(git: RunGit, root: string, from: string): Promise<void> {
  const head = `refs/heads/${INTEGRATION_BRANCH}`;
  const there = await git(['ls-remote', '--exit-code', 'origin', head], root);
  if (there.code !== 0) await must(git, root, ['push', '--quiet', 'origin', `${ref(from)}:${head}`]);
  await must(git, root, ['fetch', '--quiet', 'origin', `+${head}:${ref(INTEGRATION_BRANCH)}`]);
}

const NO_CHECK = 'No command that checks this repository was found. Set one first: the queue is only as good as its check.';
const NO_DEFAULT = 'The default branch of origin is not known. Run "git remote set-head origin --auto" in the main folder first.';
const CHERRY_PICK = 'With cherry-pick, a commit that solves a conflict with a merge cannot land: it is refused as a conflict again.';
const OWN = 'This repository has its own .mq.toml';

/**
 * The .mq.toml the repository has already: committed on the branch, which is the one the program trusts, or else in the
 * main checkout. One that Axiboard wrote there for another project is not the repository's.
 */
async function existingConfig(git: RunGit, root: string, branch: string, ours: string[]): Promise<string | null> {
  const { code, stdout } = await git(['cat-file', 'blob', `${ref(branch)}:${CONFIG}`], root);
  if (code === 0) return stdout;
  const local = read(path.join(root, CONFIG));
  return local !== null && ours.includes(local) ? null : local;
}

/** The same, with what the integration branch has when it is on origin already. */
async function findConfig(git: RunGit, root: string, { landing, ours }: SetupChoice, from: string): Promise<string | null> {
  if (landing !== 'integration') return existingConfig(git, root, from, ours);
  await must(git, root, ['fetch', '--quiet', 'origin']);
  const made = (await git(['rev-parse', '--verify', '--quiet', ref(INTEGRATION_BRANCH)], root)).code === 0;
  return existingConfig(git, root, made ? INTEGRATION_BRANCH : from, ours);
}

/** Adds the line to info/exclude unless git ignores the file already; says whether it did. */
async function exclude(git: RunGit, { root, commonDir }: Repository): Promise<boolean> {
  if ((await git(['check-ignore', '--quiet', CONFIG], root)).code === 0) return false;
  const file = path.join(commonDir, 'info', 'exclude');
  const content = read(file) ?? '';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, `${content && !content.endsWith('\n') ? '\n' : ''}${EXCLUDE_LINE}\n`);
  return true;
}

/** A file that is not Axiboard's is used as it is: what it says of landing has to be what was asked for. */
async function requireSameLanding(git: RunGit, root: string, found: QueueConfig, asked: { landing: Landing; target: string }): Promise<void> {
  const { pushPolicy } = found;
  const { landing, target } = asked;
  if (pushPolicy !== (landing === 'approve' ? 'approve' : 'auto')) {
    const does = landing === 'approve' ? 'does not wait for approval' : 'does not push without approval';
    throw new QueueError('refused', `${OWN}, with push_policy "${pushPolicy}", which ${does}. Change the file, or choose what it says.`);
  }
  const lands = found.target === 'auto' ? await autoTarget(git, root) : found.target;
  if (lands !== target) {
    throw new QueueError('refused', `${OWN}, with target_branch "${found.target}", which does not surely land on ${target}. Change the file, or choose what it says.`);
  }
}

function ownConfigWarnings(found: string, wanted: string): string[] {
  if (found === wanted) return [];
  const drains = found.split('\n').some((line) => line.replaceAll(' ', '').startsWith('auto_drain=true')) ? ['It has auto_drain on: a commit that is sent may start checks beside the ones Axiboard runs.'] : [];
  return [`${OWN}, which is used as it is: its strategy applies, and not the one chosen here.`, ...drains];
}

interface Plan {
  /** The branch the queue lands on. */
  target: string;
  /** The default branch of origin. */
  from: string;
  /** The .mq.toml to write; null when the repository has one. */
  wanted: string | null;
  /** The strategy in force: the one of the repository's file when it has one. */
  strategy: Strategy;
  warnings: string[];
}

/** What turning the queue on would do, or why it cannot: nothing is written and nothing goes to origin. */
async function plan(git: RunGit, root: string, choice: SetupChoice): Promise<Plan> {
  const from = await defaultBranch(git, root);
  if (from === null) throw new QueueError('not-configured', NO_DEFAULT);
  const target = choice.landing === 'integration' ? INTEGRATION_BRANCH : from;
  const { command } = effectiveCheck(choice.checkCommand, root);
  const wanted = renderConfig({ ...choice, target, gate: gateCommand(root, command, choice.platform) });
  const found = await findConfig(git, root, choice, from);
  if (found === null) {
    if (!command) throw new QueueError('not-configured', NO_CHECK);
    return { target, from, wanted, strategy: choice.strategy, warnings: [] };
  }
  const own = queueConfigOf(found);
  await requireSameLanding(git, root, own, { landing: choice.landing, target });
  const strategy = own.strategy === 'merge' ? 'merge' : 'cherry-pick';
  return { target, from, wanted: null, strategy, warnings: ownConfigWarnings(found, wanted) };
}

export interface Setup {
  /** What to take back when the queue is turned off. */
  written: Written;
  warnings: string[];
  target: string;
  strategy: Strategy;
}

/** Sets the repository up. */
export async function setUp(deps: GuardDeps, repository: Repository, choice: SetupChoice): Promise<Setup> {
  const { git } = deps;
  const { root } = repository;
  const { target, from, wanted, strategy, warnings } = await plan(git, root, choice);
  if (choice.landing === 'integration') await ensureIntegrationBranch(git, root, from);
  if (wanted !== null) fs.writeFileSync(path.join(root, CONFIG), wanted);
  const excluded = wanted !== null && (await exclude(git, repository));
  const { hooks, warning } = await installGuards(deps, repository, choice.engine === 'native' ? target : null);
  const extra = [warning, strategy === 'cherry-pick' ? CHERRY_PICK : null].filter((text) => text !== null);
  return { written: { config: wanted, exclude: excluded, hooks }, warnings: [...warnings, ...extra], target, strategy };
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
  // One character a byte: the other lines are written back as they were.
  const lines = excluded && fs.existsSync(excludeFile) ? fs.readFileSync(excludeFile, 'latin1') : null;
  if (lines !== null) fs.writeFileSync(excludeFile, lines.replace(`${EXCLUDE_LINE}\n`, ''), 'latin1');
}

export async function tearDown(git: RunGit, repository: Repository, written: Written): Promise<void> {
  if (written.config !== null) await removeConfig(git, repository, written);
  removeGuards(repository, written.hooks);
}
