// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The runs' page: a workflow's head (or "All workflows"), the filters and the list.
import * as React from 'react';
import * as AM from '../../../../../shared/src/actions-model';
import { ACT_ICONS, PICONS } from './icons';
import { actWorkflow, actRunsKey } from './controller';
import type { ActionsTabController } from './controller';
import { RunsList } from './runs-list';
import type { DispatchForm, Entry, Page, RepoData, Workflow } from './types';

const FILTER_KEYS: [string, string][] = [
  ['workflow', 'Workflow'],
  ['event', 'Event'],
  ['is', 'Status'],
  ['branch', 'Branch'],
  ['actor', 'Actor'],
];

/** The search box's text becomes the query: read the runs again when it changed. */
function applyQuery(controller: ActionsTabController, input: HTMLInputElement): void {
  const current = controller.current();
  if (!current || current.data.query === input.value) return;
  current.data.query = input.value;
  current.data.pageNo = 1;
  void controller.loadRuns();
}

/** Enter searches; Escape empties the box. */
function onQueryKey(controller: ActionsTabController, e: React.KeyboardEvent<HTMLInputElement>): void {
  const input = e.currentTarget;
  if (e.key === 'Enter') {
    e.preventDefault();
    applyQuery(controller, input);
  } else if (e.key === 'Escape' && input.value) {
    e.preventDefault();
    e.stopPropagation();
    input.value = '';
    applyQuery(controller, input);
  }
}

function FilterMenus({ parsed, workflowPage }: Readonly<{ parsed: Record<string, string | undefined>; workflowPage: boolean }>): React.ReactElement {
  return (
    <div className="act-filter-menus">
      {FILTER_KEYS.filter(([key]) => !(key === 'workflow' && workflowPage)).map(([key, label]) => (
        <button key={key} type="button" className={`ws-btn ws-btn--sm pr-filter-btn${parsed[key] ? ' is-on' : ''}`} data-act="filter-menu" data-key={key} aria-haspopup="true">
          {parsed[key] ? `${label}: ${parsed[key]}` : label}
          {PICONS.chevronDown(10)}
        </button>
      ))}
    </div>
  );
}

function Filters({ controller, data, workflowPage, epoch }: Readonly<{ controller: ActionsTabController; data: RepoData; workflowPage: boolean; epoch: number }>): React.ReactElement {
  const parsed = AM.parseQuery(data.query) as Record<string, string | undefined>;
  // The input's "search" event (the clear button of a search field) has no React prop.
  const wire = React.useCallback(
    (input: HTMLInputElement | null) => {
      if (!input) return undefined;
      const onSearch = () => applyQuery(controller, input);
      input.addEventListener('search', onSearch);
      return () => input.removeEventListener('search', onSearch);
    },
    [controller],
  );
  return (
    <div className="act-filters">
      <label className="pr-search act-search" title="GitHub's qualifiers: workflow:, event:, is:, branch:, actor:, created:. Other words look through the runs of the page shown.">
        {PICONS.search(12)}
        <input key={epoch} type="search" id="act-query" placeholder="Filter workflow runs" autoComplete="off" spellCheck={false} aria-label="Filter workflow runs" defaultValue={data.query} ref={wire} onKeyDown={(e) => onQueryKey(controller, e)} onBlur={(e) => applyQuery(controller, e.currentTarget)} />
      </label>
      <FilterMenus key={epoch} parsed={parsed} workflowPage={workflowPage} />
    </div>
  );
}

function PageHead({ workflow }: Readonly<{ workflow: Workflow }>): React.ReactElement {
  return (
    <div className="act-page-head">
      <div className="act-page-title">
        <h2>{workflow.name}</h2>
        {workflow.dynamic ? (
          <span className="act-subtle">Run by GitHub</span>
        ) : (
          <button type="button" className="act-link" data-act="view-workflow-file" title={workflow.path}>
            {workflow.file}
          </button>
        )}
      </div>
      <div className="act-page-actions">
        <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" data-act="workflow-menu" title="Workflow options" aria-label="Workflow options">
          {PICONS.dots(13)}
        </button>
      </div>
    </div>
  );
}

function disabledWords(state: string): string {
  if (state === 'disabled_inactivity') return "This scheduled workflow is disabled because there hasn't been activity in this repository for at least 60 days.";
  if (state === 'disabled_fork') return 'Workflows are disabled in this fork.';
  return 'This workflow was disabled manually.';
}

function DisabledBanner({ state, canWrite }: Readonly<{ state: string; canWrite: boolean }>): React.ReactElement {
  return (
    <div className="act-banner act-banner--warn">
      <span>{disabledWords(state)}</span>
      {canWrite ? (
        <button type="button" className="ws-btn ws-btn--sm" data-act="enable">
          Enable workflow
        </button>
      ) : null}
    </div>
  );
}

function DispatchBanner(): React.ReactElement {
  return (
    <div className="act-banner">
      <span>
        This workflow has a <code>workflow_dispatch</code> event trigger.
      </span>
      <button type="button" className="ws-btn ws-btn--sm ws-btn--primary" data-act="dispatch" title="Run this workflow by hand (workflow_dispatch)">
        {ACT_ICONS.play(11)}
        <span>Run workflow</span>
        {PICONS.chevronDown(10)}
      </button>
    </div>
  );
}

function ScheduleBanner({ schedule }: Readonly<{ schedule: NonNullable<DispatchForm['schedule']> }>): React.ReactElement {
  return (
    <div className="act-banner act-banner--quiet">
      <span>
        Runs on a schedule:{' '}
        {schedule.map((s, i) => (
          <React.Fragment key={i}>
            {i ? ', ' : ''}
            <code>{s.cron}</code>
            {s.timezone ? ` (${s.timezone})` : ''}
          </React.Fragment>
        ))}
      </span>
    </div>
  );
}

function WorkflowBanners({ state, canWrite, answer }: Readonly<{ state: string; canWrite: boolean; answer: DispatchForm | null | undefined }>): React.ReactElement {
  const off = AM.workflowStateText(state);
  // GitHub offers it while the workflow is enabled, to those who may run it.
  const runnable = !!(answer?.available && canWrite && state === 'active');
  const schedule = answer?.schedule || [];
  return (
    <>
      {off && state !== 'active' ? <DisabledBanner state={state} canWrite={canWrite} /> : null}
      {runnable ? <DispatchBanner /> : null}
      {schedule.length ? <ScheduleBanner schedule={schedule} /> : null}
    </>
  );
}

export function WorkflowHead({ data, workflow, form }: Readonly<{ data: RepoData; workflow: Workflow; form: Entry<DispatchForm> | undefined }>): React.ReactElement {
  return (
    <>
      <PageHead workflow={workflow} />
      <WorkflowBanners state={workflow.state} canWrite={!!data.repo?.canWrite} answer={form?.data} />
    </>
  );
}

export function RunsPage({ controller, data, page }: Readonly<{ controller: ActionsTabController; data: RepoData; page: Extract<Page, { kind: 'runs' }> }>): React.ReactElement {
  const workflow = page.workflowId ? actWorkflow(data, page.workflowId) : null;
  const entry = data.runs.get(actRunsKey(data));
  return (
    <>
      {workflow ? (
        <WorkflowHead data={data} workflow={workflow} form={data.dispatch.get(`${workflow.id}@`)} />
      ) : (
        <div className="act-page-head">
          <div className="act-page-title">
            <h2>All workflows</h2>
            <span className="act-subtle">Showing runs from all workflows</span>
          </div>
        </div>
      )}
      <Filters controller={controller} data={data} workflowPage={!!page.workflowId} epoch={controller.epoch} />
      <div id="act-runs-list">
        <RunsList data={data} entry={entry} />
      </div>
    </>
  );
}
