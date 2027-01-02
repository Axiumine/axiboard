// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a workflow's page says over its runs, and what its menu and Management's links offer.
import type { ReactNode } from 'react';
import { badgeMarkdown, GITHUB_PAGES, workflowStateText } from '@axiboard/shared/actions-model';
import { disabledWorkflowText, githubUrl } from '@axiboard/shared/actions-screen-model';
import type { ActionsRepo, DispatchAnswer, Workflow } from '@axiboard/shared/remote/dto-actions';
import { useLoaded } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { Message } from '../../ui/state';
import type { MenuEntry } from '../forges/dialogs';
import { withRemote, type Repo } from '../forges/repo';
import { answered, type Succeeded } from '../forges/text';
import { askedEdit, editActions, type ActionsContext } from './actions-data';
import type { RunPlaces } from './run-actions';

type Form = Extract<Succeeded<DispatchAnswer>, { ok: true }>;

/** The workflow's file as read: its schedule, its events and whether it may be run by hand. */
export function useWorkflowForm({ ref }: Repo, workflow: Workflow | undefined): Form | null {
  const id = workflow && !workflow.dynamic ? workflow.id : null;
  const form = useLoaded(`workflow-page ${ref.folder} ${ref.remote ?? ''} ${id ?? ''}`, async (link) => (id === null ? null : answered(await link.request('get-actions-dispatch-form', ref.projectId, ref.folder, withRemote(ref, { workflowId: id })), 'The workflow could not be read.')));
  return form.data ?? null;
}

const cronText = ({ cron, timezone }: { cron: string; timezone: string }): string => (timezone ? `${cron} (${timezone})` : cron);

function Schedule({ form }: Readonly<{ form: Form | null }>): ReactNode {
  const schedule = form?.schedule ?? [];
  return schedule.length ? <Message text={plainText(`Runs on a schedule: ${schedule.map(cronText).join(', ')}`)} /> : null;
}

export function WorkflowHead({ workflow, canWrite, form }: Readonly<{ workflow: Workflow; canWrite: boolean; form: Form | null }>): ReactNode {
  const off = workflow.state !== 'active' && workflowStateText(workflow.state) !== '';
  const runnable = !!form?.available && canWrite && workflow.state === 'active';
  const enable = canWrite ? ' (m enables it)' : '';
  return (
    <>
      <Message text={workflow.dynamic ? 'Run by GitHub' : plainText(workflow.file)} />
      {off ? <Message text={`${disabledWorkflowText(workflow.state)}${enable}`} tone="warning" /> : null}
      {runnable ? <Message text="This workflow has a workflow_dispatch event trigger. (d runs it)" /> : null}
      <Schedule form={form} />
    </>
  );
}

const DEFAULT_EVENTS = ['push', 'pull_request', 'schedule', 'workflow_dispatch'];

interface Badge {
  readonly repo: ActionsRepo;
  readonly workflow: Workflow;
  readonly form: Form | null;
}

/** "Create status badge": its Markdown for a branch and an event, copied. */
async function createBadge({ dialogs, copy }: ActionsContext, { repo, workflow, form }: Badge): Promise<void> {
  const title = 'Create status badge';
  const branch = await dialogs.prompt({ title, label: 'Branch (empty: Default branch)', verb: 'set' });
  if (branch === null) return;
  const events = form?.events.length ? form.events : DEFAULT_EVENTS;
  const event = await dialogs.pick({ title, choices: [{ id: '', title: 'Default' }, ...events.map((one) => ({ id: one, title: plainText(one) }))] });
  if (event === null) return;
  copy(badgeMarkdown({ name: workflow.name, host: repo.host, owner: repo.owner, repo: repo.repo, file: workflow.file, branch: branch.trim(), event }));
}

export function workflowEntries(context: ActionsContext, badge: Badge, places: RunPlaces): (MenuEntry | false)[] {
  const { repo, workflow } = badge;
  const off = workflowStateText(workflow.state) !== '';
  return [
    { title: 'View workflow file', run: () => places.file(workflow.path, repo.defaultBranch ?? 'HEAD') },
    { title: 'Create status badge', run: () => createBadge(context, badge) },
    repo.canWrite && off && { title: 'Enable workflow', run: () => editActions(context, { kind: 'enable', workflowId: workflow.id }) },
    repo.canWrite && !off && { title: 'Disable workflow', run: () => askedEdit(context, { title: 'Disable workflow?', text: workflow.name, yes: 'Disable' }, { kind: 'disable', workflowId: workflow.id }) },
  ];
}

const WEB_PAGES = new Set(['attestations', 'usageMetrics', 'performanceMetrics']);

/** The pages that stay on GitHub, and the repository's lockfile: a terminal gives their address. */
export function githubEntries({ copy }: ActionsContext, repo: ActionsRepo, lockfile: boolean): (MenuEntry | false)[] {
  const pages = Object.entries(GITHUB_PAGES).filter(([key]) => WEB_PAGES.has(key));
  const address = (title: string, path: string): MenuEntry => ({ title, detail: 'copy the address', run: () => copy(githubUrl(repo, path)) });
  const branch = encodeURIComponent(repo.defaultBranch || 'HEAD');
  return [...pages.map(([, page]) => address(page.label, page.path)), lockfile && address('Lockfile', `blob/${branch}/.github/workflows/actions.lock`)];
}
