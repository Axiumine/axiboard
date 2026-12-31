// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One run of the trials: every case, with each of the two versions of the instructions, one after the other, each in a
// worktree of its own that is removed after. A case that fails is a result; a CLI that does not answer ends the run.

import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import type { AgentMemory } from '../../../../shared/src/agent-knowledge';
import type { AgentProfile } from '../../../../shared/src/agent-profile';
import type { TrialCase, TrialCheck, TrialResult, TrialVersion } from '../../../../shared/src/agent-trials';
import { lender } from '../../checks/borrow';
import { repositoryRootOf } from '../../checks/repositories';
import { agentContext } from '../agent-context';
import { maskSecrets } from '../ask-prompt';
import { checkExpectation, type CheckPlace } from './checks';
import { judgeQuestion, verdictOf } from './questions';
import { ask, runCommand, runSession, type Place, type TrialMachine } from './session';
import type { TrialRunHead, TrialStore } from './store';
import { addWorktree, changesOf, keepPointer, removeWorktree, type Git } from './worktree';

export interface RunDeps {
  store: TrialStore;
  machine: TrialMachine;
  git: Git;
  /** Where the worktrees are made. */
  root: string;
  agent(id: string): AgentProfile | null;
  memory(profileId: string, projectId: string): readonly AgentMemory[];
  /** The project's own folder and its attached ones; none for a project that is gone. */
  foldersOf(projectId: string): string[];
  changed(profileId: string): void;
}

export interface RunJob {
  head: TrialRunHead;
  agent: AgentProfile;
  cases: readonly TrialCase[];
  /** The instructions of the two versions, in the order of the head's labels. */
  instructions: Record<TrialVersion, string>;
}

const VERSIONS: readonly TrialVersion[] = ['before', 'after'];

interface Done {
  one: TrialCase;
  worktree: string;
  answer: string;
  place: Place;
}

/** Who judges: the reviewer the case names, else the CLI of the agent on trial with no instructions. */
function judgeOf(deps: RunDeps, agent: AgentProfile, reviewerId: string): Pick<AgentProfile, 'cli' | 'model' | 'effort' | 'instructions'> {
  if (!reviewerId) return { cli: agent.cli, model: agent.model, effort: agent.effort, instructions: '' };
  const reviewer = deps.agent(reviewerId);
  if (!reviewer || !reviewer.approved) throw new Error('The reviewer of this case is not there, or is not approved.');
  return reviewer;
}

/** The paths a diff of git names. */
const pathsIn = (diff: string): string[] => diff.split('\n').flatMap((line) => (line.startsWith('+++ b/') ? [line.slice(6).trimEnd()] : []));

async function checked(deps: RunDeps, job: RunJob, done: Done, signal: AbortSignal): Promise<TrialCheck[]> {
  const { one, worktree, answer, place } = done;
  const diff = await changesOf(deps.git, worktree, one.commit);
  // The installed packages of the folder, borrowed once the session ended so that it cannot write in them.
  const packages = lender(String(repositoryRootOf(one.folder)), worktree, pathsIn(diff));
  const checkPlace: CheckPlace = {
    worktree,
    diff,
    answer,
    async run(command, minutes) {
      await packages.borrow();
      return runCommand(deps.machine, { command, minutes, worktree }, place, signal);
    },
    async judge(criteria, reviewerId) {
      const { cli, model, effort, instructions } = judgeOf(deps, job.agent, reviewerId);
      const question = judgeQuestion(instructions, { criteria, request: one.request, diff: maskSecrets(diff).text, answer: maskSecrets(answer).text });
      return verdictOf(await ask(deps.machine, { cli, model, effort, ...question, systemInFile: true }, place, signal));
    },
  };
  const checks: TrialCheck[] = [];
  // Those that only read come first: a command may write in the worktree.
  const ordered = [...one.expectations].sort((a, b) => Number(a.kind === 'command') - Number(b.kind === 'command'));
  try {
    for (const expected of ordered) checks.push(await checkExpectation(expected, checkPlace));
    return checks;
  } finally {
    // Before the worktree goes: removing it must never reach what the links point at.
    await packages.giveBack();
  }
}

interface Turn {
  one: TrialCase;
  version: TrialVersion;
}

async function runCase(deps: RunDeps, job: RunJob, { one, version }: Turn, signal: AbortSignal): Promise<TrialResult> {
  const { agent, head } = job;
  const worktree = path.join(deps.root, head.id, `${one.id}-${version}`);
  const place: Place = { projectId: one.projectId, folder: one.folder, claudeConfigDir: agent.claudeConfigDir };
  await mkdir(path.dirname(worktree), { recursive: true });
  await addWorktree(deps.git, one.folder, one.commit, worktree);
  try {
    const profile = { name: agent.name, role: agent.role, instructions: job.instructions[version], toolGroups: [] };
    const { text: system } = agentContext({ profile, memory: deps.memory(agent.id, one.projectId), skills: [], skillFolder: null });
    const restore = await keepPointer(worktree);
    const answer = await runSession(deps.machine, { cli: agent.cli, model: agent.model, effort: agent.effort, system, request: one.request, worktree }, place, signal).finally(restore);
    const checks = await checked(deps, job, { one, worktree, answer, place }, signal);
    return { caseId: one.id, caseName: one.name, version, pass: checks.every((check) => check.pass), checks };
  } finally {
    await removeWorktree(deps.git, one.folder, worktree);
  }
}

/** The head as the run ends. */
export async function runTrials(deps: RunDeps, job: RunJob, signal: AbortSignal): Promise<TrialRunHead> {
  try {
    return await everyCase(deps, job, signal);
  } finally {
    await rm(path.join(deps.root, job.head.id), { recursive: true, force: true });
  }
}

async function everyCase(deps: RunDeps, job: RunJob, signal: AbortSignal): Promise<TrialRunHead> {
  const { head, agent } = job;
  for (const one of job.cases) {
    // An agent or a project deleted meanwhile has nothing more to try, and nothing of it is kept.
    const isStopped = (): boolean => signal.aborted || deps.agent(agent.id) === null || !deps.foldersOf(one.projectId).includes(one.folder);
    for (const version of VERSIONS) {
      if (isStopped()) return { ...head, state: 'cancelled' };
      const result = await runCase(deps, job, { one, version }, signal);
      // What a stopped run gave is no result of the case.
      if (isStopped()) return { ...head, state: 'cancelled' };
      deps.store.addResult(head, one.projectId, result);
      head.done += 1;
      deps.store.saveRun('trials', head);
      deps.changed(agent.id);
    }
  }
  return { ...head, state: 'done' };
}
