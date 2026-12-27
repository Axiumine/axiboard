// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What GitHub and GitLab have for the user in the project's repositories: the pull requests that wait for their review,
// their own open ones and the last ones merged, and the issues assigned to them. One question to each server for all its repositories
// (pull-requests-mine.ts, gitlab/mine.ts): the first repository that is read asks it, and the others find the answer.
import { oneLine } from '../../../../shared/src/overview/plain-text';
import type { ForgeService, IssueItem, IssuesSource, MineItem, MineSource } from '../../../../shared/src/overview/sources-forge';
import type { PullItem } from '../../../../shared/src/overview/sources';
import { isList, isRecord, present } from '../../../common/unknown-values';
import type { MergedPull, MineIssue, OpenPull } from '../../pull-requests-mine';
import { checked, CHOSEN_REMOTE, SourceError, type OverviewRepo, type ReadTools, type SourceReader } from '../reading';
import { readParts, type PartRead, type ServicePlan } from '../repo-parts';
import { NO_FORGE } from './forge';

/** The channel that asks each service (app/overview-forge-wiring.ts). */
export type Channels = Readonly<Record<ForgeService, string>>;

/** What a repository that could be read names on its service. */
const onOf = ({ on }: OverviewRepo): NonNullable<OverviewRepo['on']> => present(on, 'name on the service');

/** What a server says of the repositories it was asked about, by what they are named there: `F` of each that could be read. */
interface PerServer<F> {
  repos: Partial<Record<string, F>>;
}

/** Asks each server once in a read, and gives what it said of a repository. */
export function askPerServer<F extends object>(projectId: string, { ask, repos }: Pick<ReadTools, 'ask' | 'repos'>, channels: Channels): (service: ForgeService, repo: OverviewRepo) => Promise<F> {
  const answers = new Map<string, Promise<PerServer<F>>>();
  const askOf = async (service: ForgeService, path: string, host: string): Promise<PerServer<F>> => {
    const slugs = (await repos(service))
      .filter(({ unread }) => !unread)
      .map(onOf)
      .filter((on) => on.host === host)
      .map(({ slug }) => slug);
    return ask<PerServer<F>>(channels[service], projectId, path, { host, slugs });
  };
  return async (service, repo) => {
    const { host, slug } = onOf(repo);
    const key = `${service} ${host}`;
    if (!answers.has(key)) answers.set(key, askOf(service, repo.path, host));
    const answer = await answers.get(key);
    const found = isRecord(answer) && isRecord(answer.repos) ? checked(answer.repos[slug]) : null;
    if (!isRecord(found)) throw new SourceError('The computer could not read it.');
    return found;
  };
}

/** What is asked, and how an item of the source is made of what the servers say. */
interface Asked<R, T> {
  channels: Channels;
  made: (one: R, service: ForgeService, repoPath: string) => T;
}

function plansOf<R, T>(projectId: string, tools: ReadTools, { channels, made }: Asked<R, T>): (service: ForgeService, signIn: string) => ServicePlan<T> {
  const askFor = askPerServer<{ items?: R[]; isCut?: boolean }>(projectId, tools, channels);
  return (service, signIn) => ({
    signIn,
    read: async (repo, _ask, within): Promise<PartRead<T>> => {
      const { items, isCut } = await within(() => askFor(service, repo));
      const all = (isList(items) ? items : []).map((one) => made(one, service, repo.path));
      return { items: all, total: all.length, isCut: isCut === true };
    },
  });
}

/** As a server lists it: what it says of the reviews is one of the words that the apps know. */
type MineRow = MergedPull | (OpenPull & Pick<PullItem, 'review'>);

const pullItem = (pull: MineRow, service: ForgeService, repoPath: string): MineItem => ({ ...pull, service, repoPath, title: oneLine(pull.title), author: oneLine(pull.author) });

export const mineReader: SourceReader<MineSource, 'network'> = {
  kind: 'network',
  events: [CHOSEN_REMOTE, 'edit-pull-request', 'run-pull-request-action', 'edit-gitlab-merge-request'],
  read({ id }, tools) {
    const plan = plansOf(id, tools, {
      channels: { github: 'get-pull-requests-mine', gitlab: 'get-gitlab-merge-requests-mine' },
      made: pullItem,
    });
    return readParts<MineItem>(tools, {
      none: NO_FORGE,
      services: { github: plan('github', 'Sign in to GitHub to see your reviews'), gitlab: plan('gitlab', 'Sign in to GitLab to see your reviews') },
    });
  },
};

export const issueItem = ({ number, title, labels, comments, createdAt }: MineIssue, service: ForgeService, repoPath: string): IssueItem => ({ service, repoPath, number, title: oneLine(title), labels: labels.map(oneLine), comments, createdAt });

export const myIssuesReader: SourceReader<IssuesSource, 'network'> = {
  kind: 'network',
  events: [CHOSEN_REMOTE, 'edit-issue', 'edit-gitlab-issue'],
  read({ id }, tools) {
    const plan = plansOf(id, tools, {
      channels: { github: 'get-issues-mine', gitlab: 'get-gitlab-issues-mine' },
      made: issueItem,
    });
    return readParts<IssueItem>(tools, {
      none: NO_FORGE,
      services: { github: plan('github', 'Sign in to GitHub to see your issues'), gitlab: plan('gitlab', 'Sign in to GitLab to see your issues') },
    });
  },
};
