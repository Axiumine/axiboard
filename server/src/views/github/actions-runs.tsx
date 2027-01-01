// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The workflow runs: of every workflow or of one, filtered by GitHub's search qualifiers, a page at a time, read again
// while they show. The workflows and Management are a key away.
import { useRef, useState, type ReactNode } from 'react';
import { formatDuration, runDuration, workflowStateText } from '@axiboard/shared/actions-model';
import { countText, pollDelay } from '@axiboard/shared/actions-screen-model';
import type { Run, RunsAnswer, Workflow, WorkflowsAnswer } from '@axiboard/shared/remote/dto-actions';
import { useKeys, useLoaded, type Loaded } from '../../ui/hooks';
import { List, Message, plainText, State, type ListRow } from '../../ui/kit';
import { menu } from '../forges/dialogs';
import { useEvery } from '../forges/hooks';
import { useRemotes, withRemote, type Repo } from '../forges/repo';
import { answered, joined, when, type Succeeded } from '../forges/text';
import { BudgetWarning } from './actions-budget';
import { stateOf, useActionsContext, type ActionsContext } from './actions-data';
import { pickFilter } from './actions-filters';
import { githubEntries, useWorkflowForm, workflowEntries, WorkflowHead } from './actions-workflow';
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
  return { mark, tone, title: plainText(run.title), detail: joined(label, `${run.workflow} #${run.number}`, run.branch, run.event, when(run.createdAt), formatDuration(runDuration(run, Date.now()))) };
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

async function pickWorkflow({ dialogs }: ActionsContext, answer: Succeeded<WorkflowsAnswer>, change: (next: Partial<Search>) => void): Promise<void> {
  const choices = answer.workflows.map((workflow) => ({ id: String(workflow.id), title: plainText(workflow.name), detail: joined(workflowStateText(workflow.state), workflow.file) }));
  const chosen = await dialogs.pick({ title: 'Workflows', choices: [{ id: '', title: 'All workflows' }, ...choices] });
  if (chosen !== null) change({ workflow: answer.workflows.find((workflow) => String(workflow.id) === chosen) });
}

function management(context: ActionsContext, workflows: Succeeded<WorkflowsAnswer> | undefined, chosen: Chosen): Promise<void> {
  const { workflow, form, places } = chosen;
  return menu(context.dialogs, 'Management', [
    { title: 'Pending jobs', run: () => places.manage('pending') },
    { title: 'Caches', run: () => places.manage('caches') },
    { title: 'Deployments', run: () => places.manage('deployments') },
    { title: 'Runners', run: () => places.manage('runners') },
    ...(workflows ? githubEntries(context, workflows.repo, workflows.lockfile) : []),
    ...(workflows && workflow ? workflowEntries(context, { repo: workflows.repo, workflow, form }, places) : []),
  ]);
}

function useWorkflows(repo: Repo): Loaded<Succeeded<WorkflowsAnswer>> {
  const { ref } = repo;
  return useLoaded(`workflows ${ref.folder} ${ref.remote ?? ''}`, async (link) => answered(await link.request('get-actions-workflows', ref.projectId, ref.folder, withRemote(ref, {})), 'The workflows could not be read.'));
}

interface Chosen {
  readonly workflow: Workflow | undefined;
  readonly form: ReturnType<typeof useWorkflowForm>;
  readonly places: RunsPlaces;
}

interface PageProps {
  readonly repo: Repo;
  readonly focused: boolean;
  readonly places: RunsPlaces;
}

/** Who started or restarted a run among those read so far, in order. */
function useActors(runs: readonly Run[]): readonly string[] {
  const seen = useRef(new Set<string>());
  for (const run of runs) for (const who of [run.actor, run.triggeringActor]) if (who) seen.current.add(who);
  return [...seen.current].toSorted((a, b) => a.localeCompare(b));
}

/** The chosen workflow as last read: it may have been enabled or disabled since. */
function useRunsData(repo: Repo, search: Search) {
  const runs = useRunsRead(repo, search);
  const workflows = useWorkflows(repo);
  const workflow = workflows.data?.workflows.find((one) => one.id === search.workflow?.id);
  const form = useWorkflowForm(repo, workflow);
  const context = useActionsContext(repo.ref, () => {
    runs.reload();
    workflows.reload();
  });
  const actors = useActors(runs.data?.runs ?? []);
  return { runs, workflows, workflow, form, context, actors };
}

function useRunsKeys({ repo, focused, places }: PageProps, selected: number | undefined) {
  const { search, change } = useSearch();
  const { runs, workflows, workflow, form, context, actors } = useRunsData(repo, search);
  const canWrite = !!workflows.data?.repo.canWrite;
  useEvery(focused ? pollDelay(runs.data, false, true) : false, runs.reload, runs.loading);
  const last = !runs.data || runs.data.page * runs.data.perPage >= runs.data.total;
  // By its id: the run as last read, and never one that left the list.
  const run = runs.data?.runs.find((one) => one.id === selected) ?? runs.data?.runs[0];
  const filtering = { query: search.query, actors, change: (query: string) => change({ query }) };
  useKeys(focused, [
    { key: 'w', label: 'workflows', run: () => void (workflows.data && pickWorkflow(context, workflows.data, change)) },
    { key: 'f', label: 'filter', run: () => void pickFilter(context, filtering) },
    { key: 'd', label: 'run workflow', run: () => (search.workflow ? places.dispatch(search.workflow) : context.dialogs.notice('Choose a workflow first: w.', 'error')) },
    { key: 'm', label: 'management', run: () => void management(context, workflows.data, { workflow, form, places }) },
    { key: '.', label: 'actions', run: () => void (run && runActions(context, run, { canWrite, places })) },
    { key: 'r', label: 'read again', run: runs.reload },
    ...(last ? [] : [{ key: ']', label: 'next page', run: () => change({ page: search.page + 1 }) }]),
    ...(search.page > 1 ? [{ key: '[', label: 'previous', run: () => change({ page: search.page - 1 }) }] : []),
  ]);
  return { search, runs, workflow, form, canWrite };
}

export function RunsPage(props: PageProps): ReactNode {
  const [selected, setSelected] = useState<number>();
  const { search, runs, workflow, form, canWrite } = useRunsKeys(props, selected);
  const filtered = !!search.query;
  return (
    <>
      <Message text={joined(search.workflow?.name ?? 'All workflows', search.query, search.page > 1 && `page ${search.page}`)} tone="text" />
      {workflow ? <WorkflowHead workflow={workflow} canWrite={canWrite} form={form} /> : null}
      <BudgetWarning rate={runs.data?.rate} />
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
