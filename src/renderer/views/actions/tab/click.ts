// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// actOnClick: the clicks of the sidebar and the page area, by their data-act.
import type * as React from 'react';
import { present } from '../../../../common/present';
import { elementOf } from '../../../ui/event-target';
import { findRun } from '../kept';
import { MANAGE_NAV, actWorkflow } from './controller';
import type { ActionsTabController } from './controller';
import { actOpenFilterMenu, actRunMenu, actWorkflowMenu, actDispatchDialog, actEditNow, actOpenWeb, actOpenGitHubPage } from './dialogs';
import type { RepoData, Workflow } from './types';

interface Click {
  controller: ActionsTabController;
  e: React.MouseEvent;
  target: HTMLElement;
  repoPath: string;
  data: RepoData;
}

/** The workflow whose page is shown. */
function pageWorkflow(data: RepoData): Workflow | null {
  return actWorkflow(data, data.page.kind === 'runs' ? data.page.workflowId : null);
}

function navAll({ controller, data }: Click): void {
  data.query = '';
  controller.go({ kind: 'runs', workflowId: null });
}

function navWorkflow({ controller, data, target }: Click): void {
  data.query = '';
  controller.go({ kind: 'runs', workflowId: Number(target.dataset.id) });
}

function navMore({ controller, data }: Click): void {
  data.sideAll = true;
  controller.bump();
}

function navLockfile({ data }: Click): void {
  if (data.repo) actOpenWeb(`https://${data.repo.host}/${data.repo.owner}/${data.repo.repo}/blob/${encodeURIComponent(data.repo.defaultBranch || 'HEAD')}/.github/workflows/actions.lock`, 'actions.lock');
}

function openRun({ controller, e, target }: Click): void {
  if (present(elementOf(e.target), 'click target').closest('[data-act="run-menu"]')) return;
  controller.go({ kind: 'run', runId: Number(target.dataset.id), attempt: null, tab: 'summary' });
}

function runMenu({ controller, data, e, target }: Click): void {
  e.stopPropagation();
  const found = findRun(data, target.dataset.id);
  if (found) actRunMenu(controller, target, found);
}

function clearFilter({ controller, data }: Click): void {
  data.query = '';
  data.pageNo = 1;
  controller.paintMain({ force: true });
  void controller.loadRuns();
}

function turnPage({ controller, data }: Click, pageNo: number): void {
  data.pageNo = pageNo;
  data.page = Object.assign({}, data.page, { pageNo });
  void controller.loadRuns();
}

function enableWorkflow({ controller, repoPath, data }: Click): void {
  const workflowId = data.page.kind === 'runs' ? data.page.workflowId : null;
  void actEditNow(controller, { kind: 'enable', workflowId: Number(workflowId) }, () => controller.workflowChanged(repoPath, workflowId));
}

function viewWorkflowFile({ controller, data }: Click): void {
  const workflow = pageWorkflow(data);
  if (workflow && !workflow.dynamic) controller.go({ kind: 'file', path: workflow.path, ref: data.repo?.defaultBranch || 'HEAD' });
}

const CLICKS: ReadonlyMap<string | undefined, (click: Click) => void> = new Map<string | undefined, (click: Click) => void>([
  ['nav-all', navAll],
  ['nav-workflow', navWorkflow],
  ['nav-more', navMore],
  ['nav-github', ({ data, target }) => actOpenGitHubPage(data, String(target.dataset.page))],
  ['nav-lockfile', navLockfile],
  ['back', ({ controller }) => controller.back()],
  ['retry', ({ controller }) => controller.refresh()],
  ['open-run', openRun],
  ['run-menu', runMenu],
  ['clear-filter', clearFilter],
  ['page-prev', (click) => turnPage(click, Math.max(1, click.data.pageNo - 1))],
  ['page-next', (click) => turnPage(click, click.data.pageNo + 1)],
  ['filter-menu', ({ controller, target }) => void actOpenFilterMenu(controller, target, String(target.dataset.key))],
  ['dispatch', ({ controller, data }) => actDispatchDialog(controller, pageWorkflow(data))],
  ['workflow-menu', ({ controller, data, target }) => actWorkflowMenu(controller, target, pageWorkflow(data))],
  ['enable', enableWorkflow],
  ['view-workflow-file', viewWorkflowFile],
]);

export function handleClick(controller: ActionsTabController, e: React.MouseEvent): void {
  const target = present(elementOf(e.target), 'click target').closest<HTMLElement>('[data-act]');
  if (!target || ('disabled' in target && target.disabled)) return;
  const current = controller.current();
  if (!current) return;
  const { repo, data } = current;
  const act = target.dataset.act;
  const managePage = MANAGE_NAV.get(act);
  if (managePage) {
    controller.go(managePage);
    return;
  }
  const click = CLICKS.get(act);
  // Other pages' own actions (a run, Management): their component handles them.
  if (click) click({ controller, e, target, repoPath: repo.path, data });
  else controller.hooks.click?.(controller, target, e);
}
