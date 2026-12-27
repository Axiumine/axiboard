// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sources of what a project's repositories have on GitHub and GitLab (overview/readers/forge*.ts), and the questions
// that they alone ask: a window has no channel for these. They are asked by a name and with arguments of the same form as a
// channel's, the project and the folder first, so that the hub makes them wait for GitHub's limit like the others.
import type { ForgeName } from '../../../shared/src/remote/dto-overview';
import { fieldsOf, isList } from '../../common/unknown-values';
import { gitlabIssuesForMe, mergeRequestsForMe } from '../gitlab/mine';
import { briefPipelines, defaultBranch } from '../gitlab/pipelines-brief';
import type { ManyRepos } from '../github-many';
import type { DbModule } from '../main-types';
import { forgetPullFiles, openPullFiles } from '../open-pull-files';
import { gitlabReader, pullsReader } from '../overview/readers/forge';
import { issuesReader, overlapsReader } from '../overview/readers/forge-lists';
import { mineReader, myIssuesReader } from '../overview/readers/forge-mine';
import { deploymentsReader, healthReader, runsReader } from '../overview/readers/forge-runs';
import type { SourceReaders } from '../overview/reading';
import { defaultBranches, issuesForMe, pullsForMe } from '../pull-requests-mine';

export interface ForgeReadersDeps {
  db: Pick<DbModule, 'getSetting'>;
}

type SourceNames = 'pulls' | 'mine' | 'overlaps' | 'issues' | 'myIssues' | 'runs' | 'health' | 'deployments' | 'gitlab';

export function forgeReaders({ db }: ForgeReadersDeps): Pick<SourceReaders, SourceNames> {
  return {
    pulls: pullsReader,
    mine: mineReader,
    overlaps: overlapsReader(() => fieldsOf(db.getSetting('global'))['overlappingPulls'] !== false),
    issues: issuesReader,
    myIssues: myIssuesReader,
    runs: runsReader,
    health: healthReader(),
    deployments: deploymentsReader,
    gitlab: gitlabReader,
  };
}

/** What a question is asked with, after the project: a folder of it, and the options, with the remote that was chosen for it. */
type Question = (folder: string, opts: Record<string, unknown> & { remote: string | null }) => Promise<unknown>;

/** The repositories of one server. */
function reposIn({ host, slugs }: Record<string, unknown>): ManyRepos {
  if (typeof host !== 'string' || !isList(slugs)) throw new Error('No repositories were named.');
  return { host, slugs: slugs.filter((slug) => typeof slug === 'string') };
}

const numberOf = (value: unknown): number => (typeof value === 'number' ? value : 0);

const filesOf =
  (forge: ForgeName): Question =>
  (folder, { remote, maxAge }) =>
    openPullFiles(folder, { forge, remote, maxAge: numberOf(maxAge) });

const QUESTIONS: Readonly<Record<string, Question>> = {
  'get-pull-requests-mine': (_, opts) => pullsForMe(reposIn(opts)),
  'get-issues-mine': (_, opts) => issuesForMe(reposIn(opts)),
  'get-actions-default-branches': (_, opts) => defaultBranches(reposIn(opts)),
  'get-overlapping-pulls-all': filesOf('github'),
  'get-gitlab-overlapping-pulls-all': filesOf('gitlab'),
  'get-gitlab-merge-requests-mine': (_, opts) => mergeRequestsForMe(reposIn(opts)),
  'get-gitlab-issues-mine': (_, opts) => gitlabIssuesForMe(reposIn(opts)),
  'get-gitlab-pipelines-brief': (folder, { remote, ref, count }) => briefPipelines(folder, { remote, ref: typeof ref === 'string' ? ref : null, count: numberOf(count) }),
  'get-gitlab-default-branch': (folder, { remote }) => defaultBranch(folder, remote),
};

/** Asks one of these questions, about the remote the user chose; null for a channel of the app. */
export function forgeAsker(chosenRemote: (projectId: string, service: ForgeName, folder: string) => string | null): (name: string, args: readonly unknown[]) => Promise<unknown> | null {
  const questions = new Map(Object.entries(QUESTIONS));
  return (name, [projectId, folder, opts]) => {
    const question = questions.get(name);
    if (!question) return null;
    const service = name.startsWith('get-gitlab-') ? 'gitlab' : 'github';
    return question(String(folder), { ...fieldsOf(opts), remote: chosenRemote(String(projectId), service, String(folder)) });
  };
}

/** Something was changed on a service through the app. */
export function forgeEdited(channel: string): void {
  if (/pull-request|merge-request/.test(channel)) forgetPullFiles();
}
