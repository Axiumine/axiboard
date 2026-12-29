// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pages under Management: the caches, the runners and the deployments of a repository, and a workflow file.
import { useState, type ReactNode } from 'react';
import { formatBytes, shortSha } from '@axiboard/shared/actions-model';
import { deploymentState } from '@axiboard/shared/actions-screen-model';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { Cache, Deployment, Runner } from '@axiboard/shared/remote/dto-actions';
import { useKeys, useLoaded } from '../../ui/hooks';
import { CodeText, List, Message, State, type ListRow, type Tone } from '../../ui/kit';
import { menu } from '../forges/dialogs';
import { withRemote } from '../forges/repo';
import { answered, joined, plural, when } from '../forges/text';
import { askedEdit, editActions, useActionsContext, type ActionsContext } from './actions-data';

interface Page {
  readonly repo: RepoRef;
  readonly focused: boolean;
}

const SORTS = [
  { id: 'last_accessed_at', title: 'Last used' },
  { id: 'created_at', title: 'Created' },
  { id: 'size_in_bytes', title: 'Size' },
] as const;

type Sort = (typeof SORTS)[number]['id'];

const cacheRow = (cache: Cache): ListRow => ({ title: cache.key, detail: joined(cache.ref, formatBytes(cache.size), cache.lastAccessedAt && `used ${when(cache.lastAccessedAt)}`) });

const deleteCache = (context: ActionsContext, cache: Cache) => askedEdit(context, { title: 'Delete cache?', text: cache.key, yes: 'Delete' }, { kind: 'delete-cache', cacheId: cache.id });

export function Caches({ repo, focused }: Page): ReactNode {
  const [asked, setAsked] = useState<{ sort: Sort; page: number }>({ sort: 'last_accessed_at', page: 1 });
  const caches = useLoaded(`caches ${asked.sort} ${asked.page}`, async (link) => answered(await link.request('get-actions-caches', repo.projectId, repo.folder, withRemote(repo, { sort: asked.sort, direction: 'desc' as const, page: asked.page })), 'The caches could not be read.'));
  const context = useActionsContext(repo, caches.reload);
  const last = !caches.data || caches.data.page * caches.data.perPage >= caches.data.total;
  const sort = async (): Promise<void> => {
    const chosen = await context.dialogs.pick({ title: 'Sort by', choices: [...SORTS], initial: asked.sort });
    const next = SORTS.find((one) => one.id === chosen)?.id;
    if (next) setAsked({ sort: next, page: 1 });
  };
  useKeys(focused, [
    { key: 's', label: 'sort', run: () => void sort() },
    { key: 'r', label: 'read again', run: caches.reload },
    ...(last ? [] : [{ key: ']', label: 'next page', run: () => setAsked({ ...asked, page: asked.page + 1 }) }]),
    ...(asked.page > 1 ? [{ key: '[', label: 'previous', run: () => setAsked({ ...asked, page: asked.page - 1 }) }] : []),
  ]);
  return (
    <>
      <Message text="Caches (enter deletes one)" tone="text" />
      <State of={caches}>
        {(answer) => (
          <>
            <Message text={answer.usage ? `${plural(answer.usage.count, 'cache')}, ${formatBytes(answer.usage.size)}` : plural(answer.total, 'cache')} />
            <List items={answer.caches} keyOf={(cache) => String(cache.id)} row={cacheRow} focused={focused} onOpen={(cache) => void deleteCache(context, cache)} filterable empty="This repository has no caches." />
          </>
        )}
      </State>
    </>
  );
}

const RUNNERS: Record<Runner['status'], { mark: string; tone: Tone; label: string }> = { idle: { mark: '●', tone: 'ok', label: 'Idle' }, active: { mark: '◐', tone: 'warning', label: 'Active' }, offline: { mark: '○', tone: 'muted', label: 'Offline' } };

const runnerRow = (runner: Runner): ListRow => {
  const { mark, tone, label } = RUNNERS[runner.status];
  return { mark, tone, title: runner.name, detail: joined(label, runner.os, runner.ephemeral && 'ephemeral', runner.labels.map((one) => one.name).join(', ')) };
};

async function editLabels(context: ActionsContext, runner: Runner): Promise<void> {
  const own = runner.labels.filter((label) => label.custom).map((label) => label.name);
  const text = await context.dialogs.prompt({ title: `Labels of ${runner.name}`, label: 'Separated by commas', initial: own.join(', ') });
  if (text === null) return;
  const labels = text
    .split(',')
    .map((label) => label.trim())
    .filter(Boolean);
  await editActions(context, { kind: 'runner-labels', runnerId: runner.id, labels });
}

const runnerMenu = (context: ActionsContext, runner: Runner): Promise<void> =>
  menu(context.dialogs, runner.name, [
    { title: 'Edit labels…', run: () => editLabels(context, runner) },
    { title: 'Remove runner', run: () => askedEdit(context, { title: `Remove ${runner.name}?`, text: 'GitHub forgets the runner; the machine keeps its files.', yes: 'Remove' }, { kind: 'runner-remove', runnerId: runner.id }) },
  ]);

export function Runners({ repo, focused }: Page): ReactNode {
  const runners = useLoaded('runners', async (link) => answered(await link.request('get-actions-runners', repo.projectId, repo.folder, withRemote(repo, {})), 'The runners could not be read.'));
  const context = useActionsContext(repo, runners.reload);
  useKeys(focused, [{ key: 'r', label: 'read again', run: runners.reload }]);
  return (
    <>
      <Message text="Runners" tone="text" />
      <State of={runners}>{(answer) => <List items={answer.runners} keyOf={(runner) => String(runner.id)} row={runnerRow} focused={focused} {...(answer.admin ? { onOpen: (runner: Runner) => void runnerMenu(context, runner) } : {})} filterable empty="This repository has no runners of its own." />}</State>
    </>
  );
}

const DEPLOYMENT_TONES: Record<string, Tone> = { success: 'ok', failure: 'danger', running: 'warning', waiting: 'warning' };

function deploymentRow(deployment: Deployment): ListRow {
  const { bucket, label } = deploymentState(deployment);
  return { mark: '●', tone: DEPLOYMENT_TONES[bucket] ?? 'muted', title: `${deployment.environment} ${deployment.ref}`, detail: joined(label, shortSha(deployment.sha), deployment.creator, when(deployment.createdAt)) };
}

export function Deployments({ repo, focused, onRun }: Readonly<Page & { onRun: (runId: number) => void }>): ReactNode {
  const [environment, setEnvironment] = useState('');
  const deployments = useLoaded(`deployments ${environment}`, async (link) => answered(await link.request('get-actions-deployments', repo.projectId, repo.folder, withRemote(repo, environment ? { environment } : {})), 'The deployments could not be read.'));
  const context = useActionsContext(repo, deployments.reload);
  const pick = async (): Promise<void> => {
    const names = (deployments.data?.environments ?? []).map((one) => ({ id: one.name, title: one.name, detail: one.active ? `active: ${one.active.ref}` : '' }));
    const chosen = await context.dialogs.pick({ title: 'Environments', choices: [{ id: '', title: 'All environments' }, ...names], initial: environment });
    if (chosen !== null) setEnvironment(chosen);
  };
  const open = (deployment: Deployment): void => {
    if (deployment.actions) onRun(deployment.actions.runId);
    else context.copy(deployment.environmentUrl || deployment.logUrl);
  };
  useKeys(focused, [
    { key: 'e', label: 'environment', run: () => void pick() },
    { key: 'r', label: 'read again', run: deployments.reload },
  ]);
  return (
    <>
      <Message text={`Deployments · ${environment || 'All environments'}`} tone="text" />
      <State of={deployments}>
        {(answer) => (
          <>
            <List items={answer.deployments} keyOf={(one) => String(one.id)} row={deploymentRow} focused={focused} onOpen={open} empty="No deployments." />
            {answer.hasNextPage ? <Message text="Older deployments are on GitHub." /> : null}
          </>
        )}
      </State>
    </>
  );
}

export function WorkflowFile({ repo, path, gitRef, focused }: Readonly<Page & { path: string; gitRef: string }>): ReactNode {
  const file = useLoaded(`workflow-file ${path} ${gitRef}`, async (link) => {
    const answer = await link.request('get-actions-workflow-file', repo.projectId, repo.folder, withRemote(repo, { path, ref: gitRef }));
    // An answer that is ok may still say that YAML cannot read the file: its text is shown all the same.
    if (!answer.ok) throw new Error(answer.error || 'The workflow file could not be read.');
    return answer;
  });
  return (
    <>
      <Message text={`Workflow file · ${path}`} tone="text" />
      <State of={file}>
        {(answer) => (
          <>
            {answer.error ? <Message text={answer.error} tone="danger" /> : null}
            <CodeText content={answer.text} path={path} focused={focused} />
          </>
        )}
      </State>
    </>
  );
}
