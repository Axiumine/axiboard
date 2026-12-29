// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The workflow runs: of every workflow or of one, filtered by GitHub's search qualifiers, a page at a time, read again
// while they show. The workflows and Management are a key away.
import { useState, type ReactNode } from 'react';
import { badgeMarkdown, formatDuration, runDuration, setQualifier, STATUS_FILTERS, workflowStateText } from '@axiboard/shared/actions-model';
import { countText, pollDelay } from '@axiboard/shared/actions-screen-model';
import type { Run, RunsAnswer, Workflow, WorkflowsAnswer } from '@axiboard/shared/remote/dto-actions';
import { useKeys, useLoaded, type Loaded } from '../../ui/hooks';
import { List, Message, State, type ListRow } from '../../ui/kit';
import { menu } from '../forges/dialogs';
import { useEvery } from '../forges/hooks';
import { useRemotes, withRemote, type Repo } from '../forges/repo';
import { answered, joined, when, type Succeeded } from '../forges/text';
import { askedEdit, editActions, stateOf, useActionsContext, type ActionsContext } from './actions-data';
import { runActions, type RunPlaces } from './run-actions';

export type Management = 'pending' | 'caches' | 'runners' | 'deployments';

export interface RunsPlaces extends RunPlaces {
  readonly run: (runId: number) => void;
  readonly dispatch: (workflow: Workflow) => void;
  readonly manage: (page: Management) => void;
}

interface Search {
  readonly workflow: Workflow | undefined;
  readonly query: string;
  readonly page: number;
}

const rowOf = (run: Run): ListRow => {
  const { mark, tone, label } = stateOf(run);
  return { mark, tone, title: run.title, detail: joined(label, `${run.workflow} #${run.number}`, run.branch, run.event, when(run.createdAt), formatDuration(runDuration(run, Date.now()))) };
};

function useRunsRead(repo: Repo, { workflow, query, page }: Search): Loaded<Succeeded<RunsAnswer>> {
  const { ref } = repo;
  const runs = useLoaded(`runs ${ref.folder} ${ref.remote ?? ''} ${workflow?.id ?? ''} ${query} ${page}`, async (link) => {
    const answer = await link.request('get-actions-runs', ref.projectId, ref.folder, withRemote(ref, { ...(workflow ? { workflowId: workflow.id } : {}), page, perPage: 25, query }));
    return answered(answer, 'GitHub Actions could not be read');
  });
  useRemotes(repo, runs.data);
  return runs;
}

function useSearch() {
  const [search, setSearch] = useState<Search>({ workflow: undefined, query: '', page: 1 });
  const change = (next: Partial<Search>): void => setSearch((was) => ({ ...was, page: 1, ...next }));
  return { search, change };
}

async function pickFilter(context: ActionsContext, search: Search, change: (next: Partial<Search>) => void): Promise<void> {
  const { dialogs } = context;
  await menu(dialogs, 'Filter runs', [
    {
      title: 'Filter by status',
      run: async () => {
        const choices = [{ id: '', title: 'Any status' }, ...STATUS_FILTERS.map(({ value, label }) => ({ id: value, title: label }))];
        const status = await dialogs.pick({ title: 'Filter by status', choices });
        if (status !== null) change({ query: setQualifier(search.query, 'is', status) });
      },
    },
    {
      title: 'Search',
      detail: 'branch:main actor:ann event:push',
      run: async () => {
        const query = await dialogs.prompt({ title: 'Search runs', initial: search.query });
        if (query !== null) change({ query: query.trim() });
      },
    },
    !!search.query && { title: 'Clear filter', run: () => change({ query: '' }) },
  ]);
}

async function pickWorkflow({ dialogs }: ActionsContext, answer: Succeeded<WorkflowsAnswer>, change: (next: Partial<Search>) => void): Promise<void> {
  const choices = answer.workflows.map((workflow) => ({ id: String(workflow.id), title: workflow.name, detail: joined(workflowStateText(workflow.state), workflow.file) }));
  const chosen = await dialogs.pick({ title: 'Workflows', choices: [{ id: '', title: 'All workflows' }, ...choices] });
  if (chosen !== null) change({ workflow: answer.workflows.find((workflow) => String(workflow.id) === chosen) });
}

function workflowEntries(context: ActionsContext, workflows: Succeeded<WorkflowsAnswer>, workflow: Workflow, places: RunsPlaces) {
  const { canWrite, defaultBranch } = workflows.repo;
  const off = workflowStateText(workflow.state) !== '';
  const { host, owner, repo } = workflows.repo;
  const badge = () => context.copy(badgeMarkdown({ name: workflow.name, host, owner, repo, file: workflow.file, branch: defaultBranch ?? '' }));
  return [
    { title: 'View workflow file', run: () => places.file(workflow.path, defaultBranch ?? 'HEAD') },
    { title: 'Copy status badge Markdown', run: badge },
    canWrite && off && { title: 'Enable workflow', run: () => editActions(context, { kind: 'enable', workflowId: workflow.id }) },
    canWrite && !off && { title: 'Disable workflow', run: () => askedEdit(context, { title: 'Disable workflow?', text: workflow.name, yes: 'Disable' }, { kind: 'disable', workflowId: workflow.id }) },
  ];
}

function management(context: ActionsContext, workflows: Succeeded<WorkflowsAnswer> | undefined, chosen: Workflow | undefined, places: RunsPlaces): Promise<void> {
  // As last read, not as chosen: it may have been enabled or disabled since.
  const workflow = workflows?.workflows.find((one) => one.id === chosen?.id);
  return menu(context.dialogs, 'Management', [
    { title: 'Pending jobs', run: () => places.manage('pending') },
    { title: 'Caches', run: () => places.manage('caches') },
    { title: 'Runners', run: () => places.manage('runners') },
    { title: 'Deployments', run: () => places.manage('deployments') },
    ...(workflows && workflow ? workflowEntries(context, workflows, workflow, places) : []),
  ]);
}

function useWorkflows(repo: Repo): Loaded<Succeeded<WorkflowsAnswer>> {
  const { ref } = repo;
  return useLoaded(`workflows ${ref.folder} ${ref.remote ?? ''}`, async (link) => answered(await link.request('get-actions-workflows', ref.projectId, ref.folder, withRemote(ref, {})), 'The workflows could not be read.'));
}

interface PageProps {
  readonly repo: Repo;
  readonly focused: boolean;
  readonly places: RunsPlaces;
}

function useRunsKeys({ repo, focused, places }: PageProps, selected: number | undefined) {
  const { search, change } = useSearch();
  const runs = useRunsRead(repo, search);
  const workflows = useWorkflows(repo);
  const context = useActionsContext(repo.ref, () => {
    runs.reload();
    workflows.reload();
  });
  const canWrite = !!workflows.data?.repo.canWrite;
  useEvery(focused ? pollDelay(runs.data, false, true) : false, runs.reload, runs.loading);
  const last = !runs.data || runs.data.page * runs.data.perPage >= runs.data.total;
  // By its id: the run as last read, and never one that left the list.
  const run = runs.data?.runs.find((one) => one.id === selected) ?? runs.data?.runs[0];
  useKeys(focused, [
    { key: 'w', label: 'workflows', run: () => void (workflows.data && pickWorkflow(context, workflows.data, change)) },
    { key: 'f', label: 'filter', run: () => void pickFilter(context, search, change) },
    { key: 'd', label: 'run workflow', run: () => (search.workflow ? places.dispatch(search.workflow) : context.dialogs.notice('Choose a workflow first: w.', 'error')) },
    { key: 'm', label: 'management', run: () => void management(context, workflows.data, search.workflow, places) },
    { key: '.', label: 'actions', run: () => void (run && runActions(context, run, { canWrite, places })) },
    { key: 'r', label: 'read again', run: runs.reload },
    ...(last ? [] : [{ key: ']', label: 'next page', run: () => change({ page: search.page + 1 }) }]),
    ...(search.page > 1 ? [{ key: '[', label: 'previous', run: () => change({ page: search.page - 1 }) }] : []),
  ]);
  return { search, runs };
}

export function RunsPage(props: PageProps): ReactNode {
  const [selected, setSelected] = useState<number>();
  const { search, runs } = useRunsKeys(props, selected);
  const filtered = !!search.query;
  return (
    <>
      <Message text={joined(search.workflow?.name ?? 'All workflows', search.query, search.page > 1 && `page ${search.page}`)} tone="text" />
      <State of={runs}>
        {(answer) => (
          <>
            <Message text={joined(countText(answer.total, filtered), answer.notice)} />
            <List items={answer.runs} keyOf={(run) => String(run.id)} row={rowOf} focused={props.focused} onSelect={(run) => setSelected(run.id)} onOpen={(run) => props.places.run(run.id)} empty="No workflow runs." />
          </>
        )}
      </State>
    </>
  );
}
