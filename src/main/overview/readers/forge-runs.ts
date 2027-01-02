// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What runs in the project's repositories, on GitHub Actions and in GitLab's pipelines: the latest runs, the last ones of
// the default branch, and the deployments. The runs and the deployments of GitHub are the lists of the Actions tab.
import { runDuration, runState, type StateBucket } from '../../../../shared/src/actions-model';
import { oneLine } from '../../../../shared/src/overview/plain-text';
import type { BranchHealth, DeployItem, DeploymentsSource, HealthSource, RunItem, RunsSource, RunVerdict } from '../../../../shared/src/overview/sources-forge';
import type { Deployment, DeploymentsAnswer, Run, RunsAnswer } from '../../../../shared/src/remote/dto-actions';
import { quote } from '../../../../shared/src/issue-query';
import { fieldsOf } from '../../../common/unknown-values';
import type { BriefPipeline } from '../../gitlab/pipelines-brief';
import { CHOSEN_REMOTE, listIn, partsOf, type Good, type OverviewRepo, type ReadTools, type SourceReader } from '../reading';
import { readParts, type PartRead } from '../repo-parts';
import { countIn, NO_FORGE, timeIn } from './forge';
import { askPerServer } from './forge-mine';

type Ask = ReadTools['ask'];

/** A page of the Actions tab. */
const PAGE = 25;

const VERDICTS: Readonly<Record<StateBucket, RunVerdict>> = {
  success: 'passed',
  failure: 'failed',
  cancelled: 'none',
  skipped: 'none',
  neutral: 'none',
  action: 'waiting',
  running: 'running',
  queued: 'running',
  waiting: 'waiting',
};
/** In place of GitHub's, where the widgets have a word of their own. */
const WORDS: Readonly<Record<string, string>> = { success: 'passed', failure: 'failed', in_progress: 'running' };

function runOfGitHub(repoPath: string, run: Run): RunItem {
  const { key, bucket, label } = runState(run.status, run.conclusion);
  const verdict = VERDICTS[bucket];
  const isOver = verdict !== 'running' && verdict !== 'waiting';
  return {
    service: 'github',
    repoPath,
    id: run.id,
    number: run.number,
    workflow: oneLine(run.workflow),
    title: oneLine(run.title),
    branch: oneLine(run.branch),
    verdict,
    word: WORDS[key] ?? label.toLowerCase(),
    startedAt: run.startedAt ?? run.createdAt,
    took: isOver ? runDuration(run) : null,
  };
}

/** What each status of a pipeline is, and its word when that is not the status itself. */
const PIPELINES: Readonly<Record<string, [verdict: RunVerdict, word?: string]>> = {
  success: ['passed', 'passed'],
  failed: ['failed'],
  canceled: ['none', 'cancelled'],
  canceling: ['none', 'cancelled'],
  skipped: ['none'],
  manual: ['waiting'],
  running: ['running'],
  scheduled: ['running'],
  created: ['running', 'queued'],
  pending: ['running', 'queued'],
  preparing: ['running', 'queued'],
};

function runOfGitLab(repoPath: string, { id, iid, name, status, branch, title, startedAt, took }: BriefPipeline): RunItem {
  const [verdict, word = status] = PIPELINES[status] ?? ['running' as const, 'queued'];
  return { service: 'gitlab', repoPath, id, number: iid, workflow: oneLine(name), title: oneLine(title), branch: oneLine(branch), verdict, word, startedAt, took };
}

interface Which {
  branch?: string;
  count: number;
  maxAge: number;
}

async function gitHubRuns(ask: Ask, projectId: string, path: string, { branch, count, maxAge }: Which): Promise<{ runs: Run[]; total: unknown }> {
  const query = branch === undefined ? '' : `branch:${quote(branch)}`;
  const { runs, total } = partsOf(await ask<Good<RunsAnswer>>('get-actions-runs', projectId, path, { workflowId: null, page: 1, perPage: count, query, maxAge }));
  return { runs: listIn(runs, 'the runs'), total };
}

async function gitLabRuns(ask: Ask, projectId: string, path: string, { branch, count }: Which): Promise<PartRead<RunItem>> {
  const { items, total } = partsOf(await ask<{ items: BriefPipeline[]; total: number | null }>('get-gitlab-pipelines-brief', projectId, path, { ref: branch ?? null, count }));
  const runs = listIn(items, 'the pipelines').map((one) => runOfGitLab(path, one));
  return { items: runs, total: countIn(total, runs.length) };
}

const RUN_EVENTS = [CHOSEN_REMOTE, 'edit-actions', 'edit-gitlab-pipelines'];
const TO_RUNS = { github: 'Sign in to GitHub to see the runs', gitlab: 'Sign in to GitLab to see the pipelines' };

export const runsReader: SourceReader<RunsSource, 'network'> = {
  kind: 'network',
  events: RUN_EVENTS,
  read: ({ id }, tools) =>
    readParts<RunItem>(tools, {
      none: NO_FORGE,
      order: (a, b) => timeIn(b.startedAt) - timeIn(a.startedAt),
      services: {
        github: {
          signIn: TO_RUNS.github,
          read: async ({ path }, ask) => {
            const { runs, total } = await gitHubRuns(ask, id, path, { count: PAGE, maxAge: tools.maxAge });
            return { items: runs.map((run) => runOfGitHub(path, run)), total: countIn(total, runs.length) };
          },
        },
        gitlab: { signIn: TO_RUNS.gitlab, read: ({ path }, ask) => gitLabRuns(ask, id, path, { count: PAGE, maxAge: tools.maxAge }) },
      },
    }),
};

/** The strip of the widget. */
const HEALTH_RUNS = 20;
/** Some are of a pull request from a branch with the same name, in a fork, and say nothing of this one. */
const HEALTH_READ = 40;
/** How many times longer than a list the name of a default branch holds: an hour, as it hardly ever changes. */
const BRANCH_TIMES = 60;

interface KnownBranch {
  at: number;
  branch: string;
}

/** Asks for the default branch of a repository, and remembers it: `ask` does when it is not known. */
function createBranches(): (key: string, tools: Pick<ReadTools, 'now' | 'maxAge'>, ask: () => Promise<unknown>) => Promise<string> {
  const known = new Map<string, KnownBranch>();
  return async (key, { now, maxAge }, ask) => {
    const at = now();
    const before = known.get(key);
    if (before && at - before.at >= 0 && at - before.at < maxAge * BRANCH_TIMES) return before.branch;
    const { branch } = fieldsOf(await ask());
    const name = typeof branch === 'string' ? branch : '';
    // One with nothing in it yet may have a branch at any time.
    if (name) known.set(key, { at, branch: name });
    return name;
  };
}

const isOfBranch = ({ fromFork, event }: Run): boolean => !fromFork && !event.startsWith('pull_request');

const healthOf = (branch: string, runs: RunItem[]): PartRead<BranchHealth> => ({ items: branch ? [{ branch: oneLine(branch), runs: runs.slice(0, HEALTH_RUNS) }] : [], total: branch ? 1 : 0 });

export function healthReader(): SourceReader<HealthSource, 'network'> {
  const branchOf = createBranches();
  return {
    kind: 'network',
    events: RUN_EVENTS,
    read({ id }, tools) {
      const { maxAge } = tools;
      const branches = askPerServer<{ branch: string }>(id, tools, { github: 'get-actions-default-branches', gitlab: '' });
      return readParts<BranchHealth>(tools, {
        none: NO_FORGE,
        services: {
          github: {
            signIn: TO_RUNS.github,
            read: async (repo, ask, within) => {
              const branch = await branchOf(repo.key, tools, () => within(() => branches('github', repo)));
              const runs = branch ? (await gitHubRuns(ask, id, repo.path, { branch, count: HEALTH_READ, maxAge })).runs : [];
              return healthOf(
                branch,
                runs.filter(isOfBranch).map((run) => runOfGitHub(repo.path, run)),
              );
            },
          },
          gitlab: {
            signIn: TO_RUNS.gitlab,
            read: async (repo, ask) => {
              const branch = await branchOf(repo.key, tools, () => ask('get-gitlab-default-branch', id, repo.path));
              return healthOf(branch, branch ? (await gitLabRuns(ask, id, repo.path, { branch, count: HEALTH_RUNS, maxAge })).items : []);
            },
          },
        },
      });
    },
  };
}

const RUNNING = new Set(['in_progress', 'queued']);
const FAILED = new Set(['failure', 'error']);

function stateOf(state: string): DeployItem['state'] | null {
  if (state === 'active') return 'live';
  if (state === 'waiting') return 'waiting';
  if (RUNNING.has(state)) return 'running';
  return FAILED.has(state) ? 'failed' : null;
}

/** Of an environment, from the newest: what waits, the last one when it runs or failed, and what is live under it. */
function saidOf(deployments: readonly Deployment[]): { deployment: Deployment; state: DeployItem['state'] }[] {
  const all = deployments.map((deployment) => ({ deployment, state: stateOf(deployment.state) }));
  const live = all.find(({ state }) => state === 'live');
  return all.flatMap(({ deployment, state }, at) => {
    const isSaid = state === 'waiting' || deployment === live?.deployment || (at === 0 && state !== null);
    return isSaid && state !== null ? [{ deployment, state }] : [];
  });
}

const deployItem = (repoPath: string, { id, environment, ref, sha, createdAt, actions }: Deployment, state: DeployItem['state']): DeployItem => ({ repoPath, id, environment: oneLine(environment), version: oneLine(ref) || sha.slice(0, 7), state, createdAt, runId: actions?.runId ?? null });

async function deploymentsOf(ask: Ask, projectId: string, { path }: OverviewRepo, maxAge: number): Promise<PartRead<DeployItem>> {
  const { deployments, environments, hasNextPage } = partsOf(await ask<Good<DeploymentsAnswer>>('get-actions-deployments', projectId, path, { maxAge }));
  const byPlace = new Map<string, Deployment[]>();
  for (const one of listIn(deployments, 'the deployments')) byPlace.set(one.environment, [...(byPlace.get(one.environment) ?? []), one]);
  const items = [...byPlace.values()].flatMap(saidOf).map(({ deployment, state }) => deployItem(path, deployment, state));
  // The page has the latest of all: an environment left out of it was deployed before them.
  const isCut = hasNextPage === true && listIn(environments, 'the environments').some((one) => !byPlace.has(String(fieldsOf(one)['name'])));
  return { items, total: items.length, isCut };
}

/** What waits for a yes before all, then the latest. */
const waitingFirst = (a: DeployItem, b: DeployItem): number => Number(b.state === 'waiting') - Number(a.state === 'waiting') || timeIn(b.createdAt) - timeIn(a.createdAt);

export const deploymentsReader: SourceReader<DeploymentsSource, 'network'> = {
  kind: 'network',
  events: [CHOSEN_REMOTE, 'edit-actions'],
  read: ({ id }, tools) =>
    readParts<DeployItem>(tools, {
      none: 'No GitHub repository in this project',
      order: waitingFirst,
      services: { github: { read: (repo, ask) => deploymentsOf(ask, id, repo, tools.maxAge), signIn: 'Sign in to GitHub to see the deployments' } },
    }),
};
