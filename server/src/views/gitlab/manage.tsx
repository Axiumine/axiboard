// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Manage pages of the pipelines: schedules, environments, deployments and runners, a page at a time; environments
// by state and deployments by environment. A schedule or a deployment opens its pipeline, a deployment its job too.
import { useState, type ReactNode } from 'react';
import { statusWords } from '@axiboard/shared/gitlab-ci-model';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { PipelinesManageAnswer, PipelinesSection, PipelineSchedule, ProjectDeployment, ProjectEnvironment, ProjectRunner } from '@axiboard/shared/remote/dto-gitlab';
import type { Link } from '../../link/link';
import { useKeys } from '../../ui/hooks';
import { List, Message, plainText, State, type ListRow } from '../../ui/kit';
import { menu } from '../forges/dialogs';
import { appended, useGrown, type Paging } from '../forges/more';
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

const EMPTY: Record<Section, string> = {
  schedules: 'There are no pipeline schedules.',
  environments: 'There are no environments here.',
  deployments: 'There are no deployments here.',
  runners: "No runner can take this project's jobs.",
};

/** What narrows a section: the state of environments, the environment of deployments. */
interface Narrowed {
  readonly state: string;
  readonly environment: string;
}

const firstFilter = (section: Section): Narrowed => ({ state: section === 'environments' ? 'available' : '', environment: '' });

function paramsOf(section: Section, page: number, { state, environment }: Narrowed) {
  return { section, page, ...(state ? { state } : {}), ...(environment ? { environment } : {}) };
}

interface Asked {
  readonly section: Section;
  readonly filter: Narrowed;
}

async function readPage(link: Link, repo: RepoRef, { section, filter }: Asked, page: number): Promise<Listing> {
  const answer: PipelinesManageAnswer<Section> = await link.request('get-gitlab-pipelines-manage', repo.projectId, repo.folder, withRemote(repo, paramsOf(section, page, filter)));
  const read: Extract<PipelinesManageAnswer<Section>, { ok: true }> = gitlabAnswer(answer);
  return { items: read.items, next: read.nextPage };
}

function pagingOf(repo: RepoRef, asked: Asked): Paging<Listing> {
  return {
    first: (link) => readPage(link, repo, asked, 1),
    after: (link, { items, next }) => (next === null ? null : readPage(link, repo, asked, next).then((more) => ({ items: appended<Item>(items, more.items, (item) => item.id), next: more.next }))),
  };
}

const scheduleRow = (item: PipelineSchedule): ListRow => ({
  mark: item.active ? '●' : '○',
  title: plainText(item.description),
  detail: joined(item.active ? 'active' : 'inactive', item.ref, item.cron, item.nextRunAt && `next ${when(item.nextRunAt)}`, item.owner?.name, item.lastPipeline && statusWords(item.lastPipeline.status)),
});

const environmentRow = (item: ProjectEnvironment): ListRow => ({ title: plainText(item.name), detail: joined(item.state, item.tier, item.lastDeployment && `${item.lastDeployment.ref} ${when(item.lastDeployment.createdAt)}`) });

const deploymentRow = (item: ProjectDeployment): ListRow => ({ title: plainText(`${item.environment} ${item.ref}`), detail: joined(statusWords(item.status), item.sha.slice(0, 8), item.user?.name, when(item.createdAt)) });

const runnerRow = (item: ProjectRunner): ListRow => ({ mark: item.online ? '●' : '○', title: plainText(item.description || `Runner ${item.id}`), detail: joined(item.status, item.type, item.shared && 'shared', item.paused && 'paused') });

function rowOf(item: Item): ListRow {
  if ('cron' in item) return scheduleRow(item);
  if ('lastDeployment' in item) return environmentRow(item);
  return 'environment' in item ? deploymentRow(item) : runnerRow(item);
}

interface Places {
  readonly onPipeline: (id: number) => void;
  readonly onJob: (id: number) => void;
}

async function stop(context: GitlabContext, environment: ProjectEnvironment): Promise<void> {
  const text = plainText(`Stop the environment "${environment.name}"? Its stop job runs, if it has one.`);
  if (await context.dialogs.confirm({ title: 'Stop environment?', text, yes: 'Yes, stop this environment', danger: true })) await editPipelines(context, { kind: 'environment-stop', environmentId: environment.id });
}

async function removeSchedule(context: GitlabContext, schedule: PipelineSchedule): Promise<void> {
  const text = plainText(`Delete the schedule "${schedule.description}"? Its pipelines stay.`);
  if (await context.dialogs.confirm({ title: 'Delete schedule?', text, yes: 'Yes, delete this schedule', danger: true })) await editPipelines(context, { kind: 'schedule-delete', scheduleId: schedule.id });
}

function scheduleMenu(context: GitlabContext, schedule: PipelineSchedule, { onPipeline }: Places): Promise<void> {
  const last = schedule.lastPipeline;
  return menu(context.dialogs, schedule.description, [
    schedule.active && { title: 'Run now', run: () => editPipelines(context, { kind: 'schedule-run', scheduleId: schedule.id }) },
    { title: 'Edit', run: () => editSchedule(context, schedule) },
    { title: 'Take ownership', run: () => editPipelines(context, { kind: 'schedule-take-ownership', scheduleId: schedule.id }) },
    { title: 'Delete…', run: () => removeSchedule(context, schedule) },
    !!last && { title: `Open pipeline #${last.id}`, run: () => onPipeline(last.id) },
  ]);
}

function environmentMenu(context: GitlabContext, environment: ProjectEnvironment): Promise<void> {
  const url = environment.externalUrl;
  return menu(context.dialogs, environment.name, [!!url && { title: 'Open the environment: copy its address', run: () => context.copy(url) }, environment.state === 'available' && { title: 'Stop', run: () => stop(context, environment) }]);
}

/** A deployment with neither a job nor a pipeline has nothing to open. */
async function deploymentMenu(context: GitlabContext, { environment, jobId, jobName, pipelineId }: ProjectDeployment, { onJob, onPipeline }: Places): Promise<void> {
  if (jobId === null && pipelineId === null) return;
  const name = jobName ?? `#${String(jobId)}`;
  await menu(context.dialogs, environment, [jobId !== null && { title: `Open job ${name}`, run: () => onJob(jobId) }, pipelineId !== null && { title: `Open pipeline #${pipelineId}`, run: () => onPipeline(pipelineId) }]);
}

function open(context: GitlabContext, item: Item, places: Places): void {
  if ('cron' in item) void scheduleMenu(context, item, places);
  else if ('lastDeployment' in item) void environmentMenu(context, item);
  else if ('environment' in item) void deploymentMenu(context, item, places);
}

const STATES = [
  { id: 'available', title: 'Available' },
  { id: 'stopped', title: 'Stopped' },
];

async function pickFilter(context: GitlabContext, section: Section, { filter, change }: { filter: Narrowed; change: (next: Narrowed) => void }): Promise<void> {
  if (section === 'environments') {
    const state = await context.dialogs.pick({ title: 'State of the environments', choices: STATES, initial: filter.state });
    if (state !== null) change({ ...filter, state });
    return;
  }
  const environment = await context.dialogs.prompt({ title: 'Environment', label: 'The name of an environment; empty: all', verb: 'filter', initial: filter.environment });
  if (environment !== null) change({ ...filter, environment: environment.trim() });
}

function useManage(repo: RepoRef, section: Section, focused: boolean) {
  const [filter, setFilter] = useState(() => firstFilter(section));
  const list = useGrown(`manage ${section} ${filter.state} ${filter.environment}`, pagingOf(repo, { section, filter }));
  const context = useGitlabContext(repo, list.reload);
  const narrows = section === 'environments' || section === 'deployments';
  useKeys(focused, [
    { key: 'r', label: 'read again', run: list.reload },
    ...(section === 'schedules' ? [{ key: 'n', label: 'new', run: () => void editSchedule(context, null) }] : []),
    ...(narrows ? [{ key: 'f', label: 'filter', run: () => void pickFilter(context, section, { filter, change: setFilter }) }] : []),
    ...(list.data?.next ? [{ key: 'm', label: 'load more', run: list.more }] : []),
  ]);
  return { filter, list, context };
}

export function Manage({ repo, section, focused, onPipeline, onJob }: Readonly<Places & { repo: RepoRef; section: Section; focused: boolean }>): ReactNode {
  const { filter, list, context } = useManage(repo, section, focused);
  const narrowed = joined(filter.state, filter.environment && `environment: ${filter.environment}`);
  return (
    <>
      <Message text={joined(TITLES[section], narrowed)} tone="text" />
      <State of={list}>{(data) => <List items={data.items} keyOf={(item) => String(item.id)} row={rowOf} focused={focused} onOpen={(item) => open(context, item, { onPipeline, onJob })} filterable empty={EMPTY[section]} />}</State>
    </>
  );
}
