// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The deployments of a repository: what runs in each environment, and the history, read again every 30 seconds.
import { useRef, useState, type ReactNode } from 'react';
import { shortSha } from '@axiboard/shared/actions-model';
import { deploymentState, LIST_POLL_MS } from '@axiboard/shared/actions-screen-model';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { Deployment, DeploymentsAnswer } from '@axiboard/shared/remote/dto-actions';
import type { Link } from '../../link/link';
import { useKeys, useLoaded, type Loaded } from '../../ui/hooks';
import { List, Message, plainText, State, type ListRow, type Tone } from '../../ui/kit';
import { useEvery } from '../forges/hooks';
import { menu } from '../forges/dialogs';
import { useListed, useMore } from '../forges/more';
import { withRemote } from '../forges/repo';
import { answered, joined, plural, when, type Succeeded } from '../forges/text';
import { useActionsContext, type ActionsContext } from './actions-data';

/** The first time, a list the app has just read will do: the project's Overview shows it too. */
const FIRST_AGE_MS = 60_000;

type Read = Succeeded<DeploymentsAnswer>;
type Environment = Read['environments'][number];

type Row = { readonly key: string; readonly title: string } | { readonly key: string; readonly deployment: Deployment; readonly live: boolean };

const TONES: Record<string, Tone> = { success: 'ok', failure: 'danger', running: 'warning', waiting: 'warning' };

function rowOf(row: Row): ListRow {
  if ('title' in row) return { title: row.title, tone: 'accent' };
  const { deployment, live } = row;
  const { bucket, label } = deploymentState(deployment);
  const mark = { mark: '●', tone: TONES[bucket] ?? 'muted' };
  if (live) return { ...mark, title: plainText(deployment.environment), detail: joined(deployment.ref || shortSha(deployment.sha), when(deployment.createdAt), deployment.creator) };
  return { ...mark, title: plainText(`${deployment.environment} ${deployment.ref}`), detail: joined(label, shortSha(deployment.sha), deployment.creator, when(deployment.createdAt)) };
}

/** What runs now in each environment, then the history, each under its name. */
function rowsOf(environments: readonly Environment[], history: readonly Deployment[]): Row[] {
  const live = environments.flatMap(({ name, active }) => (active ? [{ key: `env:${name}`, deployment: { ...active, environment: name }, live: true }] : []));
  const past = history.map((deployment) => ({ key: String(deployment.id), deployment, live: false }));
  const under = (title: string, rows: Row[]): Row[] => (rows.length ? [{ key: title, title }, ...rows] : []);
  return [...under('Active deployments', live), ...under('Deployment history', past)];
}

interface Places {
  readonly onRun: (runId: number) => void;
  readonly onJob: (jobId: number) => void;
}

/** "View logs": the job, or the run, of Actions that deployed, else the address of the log the deployment gave. */
function openLog(context: ActionsContext, { actions, logUrl }: Deployment, { onRun, onJob }: Places): void {
  if (!actions) context.copy(logUrl);
  else if (actions.jobId === null) onRun(actions.runId);
  else onJob(actions.jobId);
}

/** An active one offers its address first; one of the history offers both, when it has both. */
function open(context: ActionsContext, { deployment, live }: Extract<Row, { live: boolean }>, places: Places): void {
  const { environment, environmentUrl, actions, logUrl } = deployment;
  const logs = (): void => openLog(context, deployment, places);
  const site = (): boolean => context.copy(environmentUrl);
  if (!environmentUrl) logs();
  else if (live || !(actions || logUrl)) site();
  else
    void menu(context.dialogs, environment, [
      { title: 'View logs', run: logs },
      { title: 'Open: copy the address', run: site },
    ]);
}

/** What is asked beside the environment: how old a list will do, or where the next page starts. */
interface Extra {
  readonly maxAge?: number;
  readonly after?: string | null;
}

function useDeploymentsRead(repo: RepoRef, environment: string): { first: Loaded<Read>; read: (link: Link, extra: Extra) => Promise<Read> } {
  const first = useRef(true);
  const read = async (link: Link, extra: Extra): Promise<Read> => {
    const params = { ...(environment ? { environment } : {}), ...extra };
    return answered(await link.request('get-actions-deployments', repo.projectId, repo.folder, withRemote(repo, params)), 'The deployments could not be read.');
  };
  const loaded = useLoaded(`deployments ${environment}`, (link) => {
    const age = first.current ? { maxAge: FIRST_AGE_MS } : {};
    first.current = false;
    return read(link, age);
  });
  return { first: loaded, read };
}

async function pickEnvironment(context: ActionsContext, environments: readonly Environment[], { current, put }: { current: string; put: (name: string) => void }): Promise<void> {
  const names = environments.map((one) => ({ id: one.name, title: plainText(one.name), detail: one.active ? plainText(`active: ${one.active.ref}`) : '' }));
  const chosen = await context.dialogs.pick({ title: 'Environments', choices: [{ id: '', title: 'All environments' }, ...names], initial: current });
  if (chosen !== null) put(chosen);
}

function useDeployments(repo: RepoRef, focused: boolean) {
  const [environment, setEnvironment] = useState('');
  const { first, read } = useDeploymentsRead(repo, environment);
  const more = useMore<Read>(environment);
  const context = useActionsContext(repo, first.reload);
  const last = more.pages.at(-1) ?? first.data;
  const again = (): void => {
    more.drop();
    first.reload();
  };
  useEvery(focused ? LIST_POLL_MS : false, first.reload, first.loading);
  useKeys(focused, [
    { key: 'e', label: 'environment', run: () => void pickEnvironment(context, first.data?.environments ?? [], { current: environment, put: setEnvironment }) },
    { key: 'r', label: 'read again', run: again },
    ...(last?.hasNextPage ? [{ key: 'm', label: 'load more', run: () => more.load(() => read(context.link, { after: last.endCursor })) }] : []),
  ]);
  return { environment, first, more, context, hasMore: !!last?.hasNextPage };
}

export function Deployments({ repo, focused, onRun, onJob }: Readonly<Places & { repo: RepoRef; focused: boolean }>): ReactNode {
  const { environment, first, more, context, hasMore } = useDeployments(repo, focused);
  const history = useListed(
    first.data?.deployments ?? [],
    more.pages.map((page) => page.deployments),
  );
  const total = first.data ? plural(first.data.totalCount, 'deployment') : '';
  return (
    <>
      <Message text={joined('Deployments', environment || 'All environments', total)} tone="text" />
      <State of={first}>
        {(answer) => (
          <>
            <List
              items={rowsOf(answer.environments, history)}
              keyOf={(row) => row.key}
              row={rowOf}
              skips={(row) => 'title' in row}
              focused={focused}
              onOpen={(row) => {
                if ('deployment' in row) open(context, row, { onRun, onJob });
              }}
              empty="No deployments."
            />
            {hasMore ? <Message text="m loads older deployments." /> : null}
          </>
        )}
      </State>
    </>
  );
}
