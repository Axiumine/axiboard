// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Actions tab's menus and dialogs, as project-actions-view.js opens them:
// the run's and the workflow's "…" menus (showContextMenu), the filter menus
// (prOpenCheckMenu), the confirmations, "Re-run", "Create status badge" and
// "Run workflow". The dialogs are React <FormDialog>s the tab draws beside its
// page (controller.showDialog). Here: the menus and "Re-run"; the other dialogs
// and the filter menus are in their own modules, exported from here too.
import * as React from 'react';
import * as AM from '../../../../../shared/src/actions-model';
import { pageDeps } from '../page-deps';
import { actWorkflow } from './controller';
import type { ActionsTabController } from './controller';
import type { DispatchForm, Entry, Page, RepoData, Run, Workflow } from './types';
import { optionalApi } from '../../../state/optional-api';
import { present } from '../../../../common/present';
import { actConfirm, actEditNow } from './edits';
import { actBadgeDialog } from './badge-dialog';

export { actConfirm, actEditNow, actBadgeDialog };
export { DispatchField, DispatchFields } from './dispatch-fields';
export { actDispatchDialog } from './dispatch-dialog';
export { actOpenFilterMenu } from './filter-menu';

export function actOpenWeb(url: string | null | undefined, title: string): void {
  if (!url) return;
  pageDeps.openWebPagePanel({ url, title });
}

export function actOpenGitHubPage(data: RepoData, page: string): void {
  if (!data.repo) return;
  const spec = AM.GITHUB_PAGES[page];
  actOpenWeb(AM.githubPage(data.repo, page), spec ? spec.label : 'GitHub');
}

const runMetaText = (run: Run): string => `${run.workflow} #${run.number}: ${AM.triggerText(run)}`;

interface RunMenuItem {
  key?: string;
  label?: string;
  danger?: boolean;
  sep?: boolean;
}

/** What changes a run: cancelling one going on; re-running or approving. */
function changeItems(run: Run): RunMenuItem[] {
  const active = AM.isActive(run.status);
  const items: RunMenuItem[] = [active ? { key: 'cancel', label: 'Cancel run' } : { key: 'rerun', label: 'Re-run all jobs' }];
  if (!active && ['failure', 'cancelled', 'timed_out', 'startup_failure'].includes(run.conclusion || '')) items.push({ key: 'rerun-failed', label: 'Re-run failed jobs' });
  if (run.conclusion === 'action_required') items.push({ key: 'approve', label: 'Approve and run' });
  return items;
}

/** The "…" of a run in the list, as far as the account may. */
export function actRunMenuItems(run: Run, { canWrite = false } = {}): RunMenuItem[] {
  const items: RunMenuItem[] = [{ key: 'view-file', label: 'View workflow file' }];
  if (canWrite) items.push(...changeItems(run));
  items.push({ sep: true }, { key: 'web', label: 'Open on GitHub here' }, { key: 'browser', label: 'Open in the browser' });
  if (canWrite && !AM.isActive(run.status)) items.push({ sep: true }, { key: 'delete', label: 'Delete workflow run', danger: true });
  return items;
}

/** The title and the explanation of "Re-run": one job, the failed ones, or all. */
function rerunWords(jobId: number | string | null, jobName: string, failedOnly: boolean): { title: string; text: string } {
  if (jobId) return { title: `Re-run ${jobName}`, text: `This re-runs ${jobName} and the jobs that depend on it.` };
  if (failedOnly) return { title: 'Re-run failed jobs', text: 'This re-runs the failed jobs and the jobs that depend on them.' };
  return { title: 'Re-run all jobs', text: 'This re-runs every job of the run.' };
}

export function actRerunDialog(controller: ActionsTabController, run: Run, { failedOnly = false, jobId = null, jobName = '' }: { failedOnly?: boolean; jobId?: number | string | null; jobName?: string } = {}): void {
  const debug = React.createRef<HTMLInputElement>();
  const words = rerunWords(jobId, jobName, failedOnly);
  const body = (
    <>
      <p>{words.text}</p>
      <label className="act-check">
        <input type="checkbox" id="act-debug" ref={debug} /> <span>Enable debug logging</span>
      </label>
      <p className="act-subtle">Re-runs use the run&apos;s commit, ref and actor. GitHub allows them for 30 days after the run, 50 at most.</p>
    </>
  );
  actConfirm(controller, {
    title: words.title,
    body,
    primaryLabel: 'Re-run jobs',
    focusSelector: '.gg-dialog-primary',
    params: () => {
      const on = !!debug.current?.checked;
      if (jobId) return { kind: 'rerun-job', jobId: Number(jobId), debug: on };
      return { kind: 'rerun', runId: run.id, failedOnly, debug: on };
    },
  });
}

// --- The menus ---

interface MenuItem {
  label?: string;
  danger?: boolean;
  sep?: boolean;
  onClick?: () => void;
}
const showMenu = (items: MenuItem[], button: HTMLElement): void => {
  pageDeps.showContextMenu(items, { anchor: button });
};

function confirmDeleteRun(controller: ActionsTabController, data: RepoData, run: Run): void {
  actConfirm(controller, {
    title: 'Delete workflow run?',
    body: (
      <>
        <p>Are you sure you want to permanently delete this workflow run? This cannot be undone.</p>
        <p className="act-subtle">{runMetaText(run)}</p>
      </>
    ),
    primaryLabel: 'Yes, permanently delete this workflow run',
    danger: true,
    params: { kind: 'delete-run', runId: run.id },
    after: () => {
      if (data.page.kind === 'run' && String(data.page.runId) === String(run.id)) controller.back();
    },
  });
}

export function actRunMenu(controller: ActionsTabController, button: HTMLElement, run: Run): void {
  const current = controller.current();
  if (!current) return;
  const { data } = current;
  const run2 = { ...run };
  const handlers: Record<string, () => void> = {
    'view-file': () => controller.go({ kind: 'run', runId: run.id, attempt: null, tab: 'workflow' }),
    cancel: () => {
      actConfirm(controller, { title: `Cancel workflow run #${run.number}?`, body: <p>{run.title}</p>, primaryLabel: 'Cancel run', danger: true, cancelLabel: 'Keep running', params: { kind: 'cancel', runId: run.id } });
    },
    rerun: () => {
      actRerunDialog(controller, run2, { failedOnly: false });
    },
    'rerun-failed': () => {
      actRerunDialog(controller, run2, { failedOnly: true });
    },
    approve: () => {
      actConfirm(controller, { title: 'Approve and run', body: <p>This pull request comes from a fork. Approving runs its workflows with this repository&apos;s settings: read its changes first.</p>, primaryLabel: 'Approve and run', params: { kind: 'approve-fork', runId: run.id } });
    },
    web: () => actOpenWeb(run.url, `${run.workflow} #${run.number}`),
    browser: () => {
      void optionalApi()?.openExternal?.(run.url);
    },
    delete: () => confirmDeleteRun(controller, data, run),
  };
  showMenu(
    actRunMenuItems(run, { canWrite: !!data.repo?.canWrite }).map((item) =>
      item.sep
        ? { sep: true }
        : {
            label: String(item.label),
            danger: !!item.danger,
            onClick: present(handlers[String(item.key)], 'run menu action'),
          },
    ),
    button,
  );
}

/** Disable or Enable, whichever the workflow's state calls for. */
function stateItem(controller: ActionsTabController, repoPath: string, workflow: Workflow): MenuItem {
  if (workflow.state !== 'active') {
    return {
      label: 'Enable workflow',
      onClick: () => {
        void actEditNow(controller, { kind: 'enable', workflowId: workflow.id }, () => controller.workflowChanged(repoPath, workflow.id));
      },
    };
  }
  return {
    label: 'Disable workflow',
    danger: true,
    onClick: () => {
      actConfirm(controller, {
        title: 'Disable workflow?',
        body: <p>{workflow.name} stops running on its triggers until it is enabled again. Runs already going go on; re-runs are refused while it is disabled.</p>,
        primaryLabel: 'Disable workflow',
        danger: true,
        params: { kind: 'disable', workflowId: workflow.id },
        after: () => controller.workflowChanged(repoPath, workflow.id),
      });
    },
  };
}

export function actWorkflowMenu(controller: ActionsTabController, button: HTMLElement, workflow: Workflow | null): void {
  if (!workflow) return;
  const current = controller.current();
  if (!current) return;
  const { repo, data } = current;
  const canWrite = !!data.repo?.canWrite;
  const items: MenuItem[] = [];
  if (!workflow.dynamic) items.push({ label: 'View workflow file', onClick: () => controller.go({ kind: 'file', path: workflow.path, ref: data.repo?.defaultBranch || 'HEAD' }) });
  items.push({ label: 'Create status badge', onClick: () => actBadgeDialog(controller, workflow) });
  if (canWrite && !workflow.dynamic) items.push({ sep: true }, stateItem(controller, repo.path, workflow));
  items.push({ sep: true }, { label: 'Open on GitHub here', onClick: () => actOpenWeb(workflow.url && data.repo ? `https://${data.repo.host}/${data.repo.owner}/${data.repo.repo}/actions/workflows/${encodeURIComponent(workflow.file)}` : workflow.url, workflow.name) });
  showMenu(items, button);
}

// Used by the tab: a workflow's entry in the dispatch map.
export type { Entry, Page, DispatchForm };
export { actWorkflow };
