// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tab's sidebar: the workflows and Management; on a run's pages the way
// back, the Summary, the jobs and the run's details.
import * as React from 'react';
import * as AM from '../../../../../shared/src/actions-model';
import { ACT_ICONS, PICONS } from './icons';
import { StateIcon } from './state-icon';
import type { Page, RepoData, Workflow } from './types';
import { kept } from '../kept';

const ACT_SIDE_SHOWN = 50;

interface NavItemProps {
  attrs: Record<string, string>;
  label: React.ReactNode;
  on: boolean;
  extra?: React.ReactNode;
  icon?: React.ReactNode;
}

function NavItem({ attrs, label, on, extra, icon }: Readonly<NavItemProps>): React.ReactElement {
  return (
    <button type="button" className={`act-nav-item${on ? ' is-on' : ''}`} {...attrs} aria-current={on ? 'page' : undefined}>
      {icon}
      <span className="act-nav-label">{label}</span>
      {extra}
    </button>
  );
}

/** A workflow of the list, with why it does not run when it does not. */
function WorkflowItem({ workflow: w, page }: Readonly<{ workflow: Workflow; page: Page }>): React.ReactElement {
  const off = AM.workflowStateText(w.state);
  const tag = off.startsWith('Disabled') ? 'Disabled' : off;
  return <NavItem attrs={{ 'data-act': 'nav-workflow', 'data-id': String(w.id), title: w.dynamic ? `${w.name} (run by GitHub)` : w.path }} label={w.name} on={page.kind === 'runs' && String(page.workflowId) === String(w.id)} extra={off ? <span className="act-nav-tag">{tag}</span> : ''} />;
}

function WorkflowSection({ data }: Readonly<{ data: RepoData }>): React.ReactElement {
  const list = data.workflows.data?.workflows || [];
  const shown = data.sideAll ? list : list.slice(0, ACT_SIDE_SHOWN);
  const none = data.workflows.loading ? 'Reading…' : 'No workflows';
  return (
    <div className="act-side-section">
      <div className="act-side-head">Workflows</div>
      {shown.length ? shown.map((w) => <WorkflowItem key={w.id} workflow={w} page={data.page} />) : <div className="act-side-note">{none}</div>}
      {list.length > shown.length ? (
        <button type="button" className="act-nav-more" data-act="nav-more">
          Show more workflows…
        </button>
      ) : null}
    </div>
  );
}

/** The entries that open a page of GitHub in the app. */
function GitHubItems({ lockfile }: Readonly<{ lockfile: boolean | undefined }>): React.ReactElement {
  const ext = (icon: React.ReactNode): React.ReactNode => <span className="act-nav-ext">{icon}</span>;
  const external = ACT_ICONS.globe(11);
  return (
    <>
      <NavItem attrs={{ 'data-act': 'nav-github', 'data-page': 'attestations', title: "Opens GitHub's page in the app" }} label="Attestations" on={false} extra={ext(external)} icon={ACT_ICONS.shield(13)} />
      <NavItem attrs={{ 'data-act': 'nav-github', 'data-page': 'usageMetrics', title: "Opens GitHub's page in the app" }} label="Usage metrics" on={false} extra={ext(external)} icon={ACT_ICONS.chart(13)} />
      <NavItem attrs={{ 'data-act': 'nav-github', 'data-page': 'performanceMetrics', title: "Opens GitHub's page in the app" }} label="Performance metrics" on={false} extra={ext(external)} icon={ACT_ICONS.gauge(13)} />
      {lockfile ? <NavItem attrs={{ 'data-act': 'nav-lockfile', title: 'Opens .github/workflows/actions.lock' }} label="Lockfile" on={false} extra={ext(ACT_ICONS.file(11))} icon={ACT_ICONS.lock(13)} /> : null}
    </>
  );
}

function ManagementSection({ page, lockfile }: Readonly<{ page: Page; lockfile: boolean | undefined }>): React.ReactElement {
  return (
    <div className="act-side-section">
      <div className="act-side-head">Management</div>
      <NavItem attrs={{ 'data-act': 'nav-pending', title: 'Jobs waiting to start, and why' }} label="Pending jobs" on={page.kind === 'pending'} icon={ACT_ICONS.waiting(13)} />
      <NavItem attrs={{ 'data-act': 'nav-caches' }} label="Caches" on={page.kind === 'caches'} icon={ACT_ICONS.database(13)} />
      <NavItem attrs={{ 'data-act': 'nav-deployments' }} label="Deployments" on={page.kind === 'deployments'} icon={ACT_ICONS.rocket(13)} />
      <NavItem attrs={{ 'data-act': 'nav-runners' }} label="Runners" on={page.kind === 'runners'} icon={ACT_ICONS.server(13)} />
      <GitHubItems lockfile={lockfile} />
    </div>
  );
}

export function Sidebar({ data }: Readonly<{ data: RepoData }>): React.ReactElement {
  const page = data.page;
  return (
    <>
      <div className="act-side-section">
        <NavItem attrs={{ 'data-act': 'nav-all' }} label="All workflows" on={page.kind === 'runs' && !page.workflowId} icon={ACT_ICONS.workflow(13)} />
      </div>
      <WorkflowSection data={data} />
      <ManagementSection page={page} lockfile={data.workflows.data?.lockfile} />
    </>
  );
}

type RunPages = Extract<Page, { kind: 'run' | 'job' }>;

function JobsSection({ data, page }: Readonly<{ data: RepoData; page: RunPages }>): React.ReactElement {
  const entry = kept(data.extra, `run:${page.runId}@${page.attempt || ''}`);
  const jobs = entry?.data?.jobs || [];
  const none = entry?.loading ? 'Reading…' : 'No jobs';
  return (
    <div className="act-side-section">
      <div className="act-side-head">Jobs</div>
      {jobs.length ? (
        jobs.map((job) => <NavItem key={job.id} attrs={{ 'data-act': 'open-job', 'data-id': String(job.id), title: job.name }} label={job.name} on={page.kind === 'job' && String(page.jobId) === String(job.id)} icon={<StateIcon state={AM.runState(job.status, job.conclusion)} size={13} />} />)
      ) : (
        <div className="act-side-note">{none}</div>
      )}
    </div>
  );
}

/** The sidebar of a run's pages: back, Summary, the jobs, Run details. */
export function RunSidebar({ data, page }: Readonly<{ data: RepoData; page: RunPages }>): React.ReactElement {
  const run = kept(data.extra, `run:${page.runId}@${page.attempt || ''}`)?.data?.run;
  const tab = page.kind === 'run' ? page.tab || 'summary' : null;
  return (
    <>
      <div className="act-side-section">
        <button type="button" className="act-back" data-act="back">
          {PICONS.back(12)}
          <span>{run ? run.workflow : 'Back'}</span>
        </button>
        <NavItem attrs={{ 'data-act': 'run-tab', 'data-tab': 'summary' }} label="Summary" on={tab === 'summary'} icon={ACT_ICONS.workflow(13)} />
      </div>
      <JobsSection data={data} page={page} />
      <div className="act-side-section">
        <div className="act-side-head">Run details</div>
        <NavItem attrs={{ 'data-act': 'run-tab', 'data-tab': 'usage' }} label="Usage" on={tab === 'usage'} icon={ACT_ICONS.timer(13)} />
        <NavItem attrs={{ 'data-act': 'run-tab', 'data-tab': 'workflow' }} label="Workflow file" on={tab === 'workflow'} icon={ACT_ICONS.file(13)} />
      </div>
    </>
  );
}
