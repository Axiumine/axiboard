// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What GitHub or GitLab say of one repository of a task: its failed checks and the
// last update of its open pull or merge requests, through gh and glab. Only what
// the condition asks for is given. The reasons for what could not be read are
// fixed words: what the programs say may name a remote's address.
import { fieldsOf, isList } from '../../common/unknown-values';
import { projectEndpoint, restGet } from '../gitlab/api';
import { targetFor } from '../gitlab/mr-target';
import type { ProjectTarget } from '../gitlab/remote';
import { graphql, resolveRepo } from '../pull-requests';
import type { RepoTarget } from '../pull-requests';
import type { Condition, FolderState } from './condition';

interface ForgeReading {
  read: FolderState;
  failures: string[];
}

type Wanted = Pick<Condition, 'checks' | 'pulls'>;

const WHY: Record<string, string> = {
  'gh-missing': 'the GitHub CLI (gh) is missing',
  'gh-auth': 'gh is not signed in',
  'glab-missing': 'the GitLab CLI (glab) is missing',
  'glab-auth': 'glab is not signed in',
};

const unread = (why: string): ForgeReading => ({ read: {}, failures: [why] });

const list = (value: unknown): unknown[] => (isList(value) ? value : []);

/** The newest of the times `items` hold under `key`, by the server's clock; 0 for none. */
const newest = (items: unknown[], key: string): number => Math.max(0, ...items.map((item) => Date.parse(String(fieldsOf(item)[key])) || 0));

// --- GitHub ---

const QUERY = `query($owner: String!, $repo: String!) {
  repository(owner: $owner, name: $repo) {
    defaultBranchRef { target { ... on Commit { oid statusCheckRollup { state } } } }
    pullRequests(states: OPEN, first: 50, orderBy: { field: UPDATED_AT, direction: DESC }) {
      nodes { updatedAt headRefOid commits(last: 1) { nodes { commit { statusCheckRollup { state } } } } }
    }
  }
}`;

const FAILED = new Set<unknown>(['FAILURE', 'ERROR']);

/** The commits with a failed check: the head of the default branch and those of the open pull requests. */
function failedHeads(branch: unknown, pulls: unknown[]): string[] {
  const heads = pulls.map((pull) => {
    const { headRefOid, commits } = fieldsOf(pull);
    const [last] = list(fieldsOf(commits).nodes);
    return { sha: headRefOid, rollup: fieldsOf(fieldsOf(last).commit).statusCheckRollup };
  });
  const { oid, statusCheckRollup } = fieldsOf(fieldsOf(branch).target);
  heads.push({ sha: oid, rollup: statusCheckRollup });
  const failed = heads.filter((head) => FAILED.has(fieldsOf(head.rollup).state)).map((head) => head.sha);
  return [...new Set(failed.filter((sha) => typeof sha === 'string'))];
}

async function github(target: RepoTarget, wanted: Wanted): Promise<ForgeReading> {
  const answer = await graphql<unknown>(target, QUERY, { owner: target.owner, repo: target.repo });
  if ('error' in answer) return unread(WHY[answer.code] ?? 'GitHub did not answer');
  const { defaultBranchRef, pullRequests } = fieldsOf(fieldsOf(answer.data).repository);
  const pulls = list(fieldsOf(pullRequests).nodes);
  const read: FolderState = {
    ...(wanted.checks && { failing: failedHeads(defaultBranchRef, pulls) }),
    ...(wanted.pulls && { pulls: newest(pulls, 'updatedAt') }),
  };
  return { read, failures: [] };
}

// --- GitLab ---

/** One list of the project, newest first, as the mark `key`: the time of its newest entry. */
async function gitlabMark(target: ProjectTarget, rest: string, key: 'pulls' | 'pipelines'): Promise<ForgeReading> {
  const answer = await restGet(target, projectEndpoint(target, rest));
  if ('error' in answer) return unread(WHY[answer.code] ?? 'GitLab did not answer');
  if (!isList(answer.json)) return unread('GitLab did not answer');
  return { read: { [key]: newest(answer.json, 'updated_at') }, failures: [] };
}

// Failed pipelines give a mark and not a set: old ones come back into the page of 20.
async function gitlab(target: ProjectTarget, wanted: Wanted): Promise<ForgeReading> {
  const asked: Promise<ForgeReading>[] = [];
  if (wanted.pulls) asked.push(gitlabMark(target, '/merge_requests?state=opened&order_by=updated_at&per_page=20', 'pulls'));
  if (wanted.checks) asked.push(gitlabMark(target, '/pipelines?status=failed&order_by=updated_at&per_page=20', 'pipelines'));
  const marks = await Promise.all(asked);
  const read: FolderState = {};
  for (const mark of marks) Object.assign(read, mark.read);
  return { read, failures: marks.flatMap((mark) => mark.failures) };
}

/** null when the repository of `dir` has no GitHub or GitLab remote. */
async function forgeSignals(dir: string, wanted: Wanted): Promise<ForgeReading | null> {
  try {
    const repository = await resolveRepo(dir);
    if (repository) return await github(repository, wanted);
    const { target, failure } = await targetFor(dir);
    if (target) return await gitlab(target, wanted);
    return failure.code === 'no-project' ? null : unread(WHY[failure.code] ?? 'GitLab did not answer');
  } catch {
    return unread('Git could not read the repository');
  }
}

export { forgeSignals };
