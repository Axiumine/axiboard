// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitHub Actions of a project's repository: the runs, a run and its jobs, a job's steps and logs, "Run workflow" and
// Management.
import type { ReactNode } from 'react';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { Job, Workflow } from '@axiboard/shared/remote/dto-actions';
import type { ViewProps, ViewTarget } from '../../ui/contract';
import { usePages, type Pages } from '../forges/hooks';
import { PageStack } from '../forges/pages';
import { RepoGate, type Repo } from '../forges/repo';
import { useActionsContext } from './actions-data';
import { Dispatch, reviewDeployments } from './actions-forms';
import { Caches } from './actions-caches';
import { Deployments } from './actions-deployments';
import { JobLog, JobPage, type JobPlaces } from './actions-job';
import { Runners, WorkflowFile } from './actions-manage';
import { Pending } from './actions-pending';
import { RunPage, type ReadRun, type RunPagePlaces } from './actions-run';
import { RunsPage, type Management, type RunsPlaces } from './actions-runs';

type Page =
  | { readonly name: 'runs' }
  | { readonly name: 'run'; readonly runId: number }
  | { readonly name: 'job'; readonly jobId: number }
  | { readonly name: 'log'; readonly job: Job }
  | { readonly name: 'file'; readonly path: string; readonly ref: string }
  | { readonly name: 'dispatch'; readonly workflow: Workflow }
  | { readonly name: 'pending' }
  | { readonly name: 'caches' }
  | { readonly name: 'runners' }
  | { readonly name: 'deployments' };

interface ShownProps {
  readonly page: Page;
  readonly gate: Repo;
  readonly repo: RepoRef;
  readonly focused: boolean;
  readonly pages: Pages<Page>;
}

function placesOf(pages: Pages<Page>, review: (run: ReadRun) => void): RunsPlaces & RunPagePlaces {
  return {
    file: (path, ref) => pages.open({ name: 'file', path, ref }),
    run: (runId) => pages.open({ name: 'run', runId }),
    dispatch: (workflow) => pages.open({ name: 'dispatch', workflow }),
    manage: (name) => pages.open({ name }),
    job: (jobId) => pages.open({ name: 'job', jobId }),
    review,
  };
}

function Management({ page, repo, focused, pages }: Readonly<ShownProps & { page: { name: Management } }>): ReactNode {
  const onRun = (runId: number): void => pages.open({ name: 'run', runId });
  if (page.name === 'caches') return <Caches repo={repo} focused={focused} />;
  if (page.name === 'runners') return <Runners repo={repo} focused={focused} />;
  if (page.name === 'deployments') return <Deployments repo={repo} focused={focused} onRun={onRun} onJob={(jobId) => pages.open({ name: 'job', jobId })} />;
  return <Pending repo={repo} focused={focused} onRun={onRun} />;
}

function Other({ page, repo, focused, pages }: Readonly<ShownProps & { page: Exclude<Page, { name: 'runs' | 'run' | 'job' | Management }> }>): ReactNode {
  if (page.name === 'log') return <JobLog repo={repo} job={page.job} focused={focused} />;
  if (page.name === 'file') return <WorkflowFile repo={repo} path={page.path} gitRef={page.ref} focused={focused} />;
  return <Dispatch repo={repo} workflow={page.workflow} focused={focused} onDone={pages.back} />;
}

const jobPlaces = (pages: Pages<Page>): JobPlaces => ({ log: (job) => pages.open({ name: 'log', job }) });

function Shown({ page, gate, repo, focused, pages }: ShownProps): ReactNode {
  const context = useActionsContext(repo, () => undefined);
  const places = placesOf(pages, (run) => void reviewDeployments(context, run));
  if (page.name === 'runs') return <RunsPage repo={gate} focused={focused} places={places} />;
  if (page.name === 'run') return <RunPage repo={repo} runId={page.runId} focused={focused} places={places} />;
  if (page.name === 'job') return <JobPage repo={repo} jobId={page.jobId} focused={focused} places={jobPlaces(pages)} />;
  if (page.name === 'pending' || page.name === 'caches' || page.name === 'runners' || page.name === 'deployments') return <Management page={{ name: page.name }} gate={gate} repo={repo} focused={focused} pages={pages} />;
  return <Other page={page} gate={gate} repo={repo} focused={focused} pages={pages} />;
}

const MANAGEMENT: readonly Management[] = ['pending', 'caches', 'runners', 'deployments'];

/** The pages another view asks for: a run, a job of it, or one of Management's. */
function firstPages(target: ViewTarget): readonly Page[] {
  const runs: Page = { name: 'runs' };
  const runId = Number(target.focusOn?.['run'] ?? 0);
  const jobId = Number(target.focusOn?.['job'] ?? 0);
  const run: readonly Page[] = runId ? [runs, { name: 'run', runId }] : [runs];
  if (jobId) return [...run, { name: 'job', jobId }];
  if (runId) return run;
  const asked = MANAGEMENT.find((name) => name === target.focusOn?.['page']);
  return asked ? [runs, { name: asked }] : [runs];
}

function Actions({ repo, target, focused }: Readonly<{ repo: Repo; target: ViewTarget; focused: boolean }>): ReactNode {
  const pages = usePages<Page>(() => firstPages(target), focused);
  return (
    <PageStack pages={pages} focused={focused}>
      {(page, live) => <Shown page={page} gate={repo} repo={repo.ref} focused={live} pages={pages} />}
    </PageStack>
  );
}

export function ActionsView({ target, focused }: ViewProps): ReactNode {
  return (
    <RepoGate target={target} focused={focused} service="github">
      {(repo) => <Actions repo={repo} target={target} focused={focused} />}
    </RepoGate>
  );
}
