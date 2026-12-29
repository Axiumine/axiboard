// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Manage pages of the pipelines: schedules, environments, deployments and runners, a page at a time.
import { useRef, type ReactNode } from 'react';
import { statusWords } from '@axiboard/shared/gitlab-ci-model';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { PipelinesManageAnswer, PipelinesSection, PipelineSchedule, ProjectDeployment, ProjectEnvironment, ProjectRunner } from '@axiboard/shared/remote/dto-gitlab';
import type { Link } from '../../link/link';
import { useKeys, useLoaded } from '../../ui/hooks';
import { List, Message, State, type ListRow } from '../../ui/kit';
import { menu } from '../forges/dialogs';
import { withRemote } from '../forges/repo';
import { joined, when } from '../forges/text';
import { editPipelines, gitlabAnswer, useGitlabContext, type GitlabContext } from './gitlab-data';
import { editSchedule } from './schedules';

export type Section = PipelinesSection;

type Item = PipelineSchedule | ProjectEnvironment | ProjectDeployment | ProjectRunner;

interface Listing {
  readonly items: Item[];
  readonly next: number | null;
}

const TITLES: Record<Section, string> = { schedules: 'Schedules', environments: 'Environments', deployments: 'Deployments', runners: 'Runners' };

async function read(link: Link, repo: RepoRef, section: Section, pages: number): Promise<Listing> {
  const items: Item[] = [];
  let next: number | null = 1;
  for (let at = 0; at < pages && next !== null; at += 1) {
    const answer: PipelinesManageAnswer<Section> = await link.request('get-gitlab-pipelines-manage', repo.projectId, repo.folder, withRemote(repo, { section, page: next }));
    const page: Extract<PipelinesManageAnswer<Section>, { ok: true }> = gitlabAnswer(answer);
    items.push(...page.items);
    next = page.nextPage;
  }
  return { items, next };
}

const scheduleRow = (item: PipelineSchedule): ListRow => ({
  mark: item.active ? '●' : '○',
  title: item.description,
  detail: joined(item.active ? 'active' : 'inactive', item.ref, item.cron, item.nextRunAt && `next ${when(item.nextRunAt)}`, item.owner?.name, item.lastPipeline && statusWords(item.lastPipeline.status)),
});

const environmentRow = (item: ProjectEnvironment): ListRow => ({ title: item.name, detail: joined(item.state, item.tier, item.lastDeployment && `${item.lastDeployment.ref} ${when(item.lastDeployment.createdAt)}`) });

const deploymentRow = (item: ProjectDeployment): ListRow => ({ title: `${item.environment} ${item.ref}`, detail: joined(statusWords(item.status), item.sha.slice(0, 8), item.user?.name, when(item.createdAt)) });

const runnerRow = (item: ProjectRunner): ListRow => ({ mark: item.online ? '●' : '○', title: item.description || `Runner ${item.id}`, detail: joined(item.status, item.type, item.shared && 'shared', item.paused && 'paused') });

function rowOf(item: Item): ListRow {
  if ('cron' in item) return scheduleRow(item);
  if ('lastDeployment' in item) return environmentRow(item);
  return 'environment' in item ? deploymentRow(item) : runnerRow(item);
}

async function stop(context: GitlabContext, environment: ProjectEnvironment): Promise<void> {
  const text = `Stop the environment "${environment.name}"? Its stop job runs, if it has one.`;
  if (await context.dialogs.confirm({ title: 'Stop environment?', text, yes: 'Stop', danger: true })) await editPipelines(context, { kind: 'environment-stop', environmentId: environment.id });
}

async function removeSchedule(context: GitlabContext, schedule: PipelineSchedule): Promise<void> {
  const text = `${schedule.description}\n\nThe schedule is deleted on GitLab. This cannot be undone.`;
  if (await context.dialogs.confirm({ title: 'Delete schedule?', text, yes: 'Delete', danger: true })) await editPipelines(context, { kind: 'schedule-delete', scheduleId: schedule.id });
}

const scheduleMenu = (context: GitlabContext, schedule: PipelineSchedule): Promise<void> =>
  menu(context.dialogs, schedule.description, [
    { title: 'Run now', run: () => editPipelines(context, { kind: 'schedule-run', scheduleId: schedule.id }) },
    { title: 'Edit', run: () => editSchedule(context, schedule) },
    { title: 'Take ownership', run: () => editPipelines(context, { kind: 'schedule-take-ownership', scheduleId: schedule.id }) },
    { title: 'Delete…', run: () => removeSchedule(context, schedule) },
  ]);

function environmentMenu(context: GitlabContext, environment: ProjectEnvironment): Promise<void> {
  const url = environment.externalUrl;
  return menu(context.dialogs, environment.name, [!!url && { title: 'Open the environment: copy its address', run: () => context.copy(url) }, environment.state !== 'stopped' && { title: 'Stop', run: () => stop(context, environment) }]);
}

function open(context: GitlabContext, item: Item): void {
  if ('cron' in item) void scheduleMenu(context, item);
  else if ('lastDeployment' in item) void environmentMenu(context, item);
}

export function Manage({ repo, section, focused }: Readonly<{ repo: RepoRef; section: Section; focused: boolean }>): ReactNode {
  const pages = useRef(1);
  const list = useLoaded(`manage ${section}`, (link) => read(link, repo, section, pages.current));
  const context = useGitlabContext(repo, list.reload);
  const more = (): void => {
    pages.current += 1;
    list.reload();
  };
  useKeys(focused, [{ key: 'r', label: 'read again', run: list.reload }, ...(section === 'schedules' ? [{ key: 'n', label: 'new', run: () => void editSchedule(context, null) }] : []), ...(list.data?.next ? [{ key: 'm', label: 'load more', run: more }] : [])]);
  return (
    <>
      <Message text={TITLES[section]} tone="text" />
      <State of={list}>{(data) => <List items={data.items} keyOf={(item) => String(item.id)} row={rowOf} focused={focused} onOpen={(item) => open(context, item)} filterable empty={`No ${TITLES[section].toLowerCase()}.`} />}</State>
    </>
  );
}
