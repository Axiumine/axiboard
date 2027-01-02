// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The runners of a repository, under Management, and a workflow file.
import type { ReactNode } from 'react';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { Runner } from '@axiboard/shared/remote/dto-actions';
import { useKeys, useLoaded } from '../../ui/hooks';
import { CodeText, List, Message, plainText, State, type ListRow, type Tone } from '../../ui/kit';
import { menu } from '../forges/dialogs';
import { withRemote } from '../forges/repo';
import { answered, joined } from '../forges/text';
import { askedEdit, editActions, useActionsContext, type ActionsContext } from './actions-data';

interface Page {
  readonly repo: RepoRef;
  readonly focused: boolean;
}

const RUNNERS: Record<Runner['status'], { mark: string; tone: Tone; label: string }> = { idle: { mark: '●', tone: 'ok', label: 'Idle' }, active: { mark: '◐', tone: 'warning', label: 'Active' }, offline: { mark: '○', tone: 'muted', label: 'Offline' } };

const runnerRow = (runner: Runner): ListRow => {
  const { mark, tone, label } = RUNNERS[runner.status];
  return { mark, tone, title: plainText(runner.name), detail: joined(label, runner.os, runner.ephemeral && 'ephemeral', runner.labels.map((one) => one.name).join(', ')) };
};

async function editLabels(context: ActionsContext, runner: Runner): Promise<void> {
  const own = runner.labels.filter((label) => label.custom).map((label) => label.name);
  const text = await context.dialogs.prompt({ title: plainText(`Labels of ${runner.name}`), label: 'Separated by commas', verb: 'save', initial: own.join(', ') });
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

export function WorkflowFile({ repo, path, gitRef, focused }: Readonly<Page & { path: string; gitRef: string }>): ReactNode {
  const file = useLoaded(`workflow-file ${path} ${gitRef}`, async (link) => {
    const answer = await link.request('get-actions-workflow-file', repo.projectId, repo.folder, withRemote(repo, { path, ref: gitRef }));
    // An answer that is ok may still say that YAML cannot read the file: its text is shown all the same.
    if (!answer.ok) throw new Error(answer.error || 'The workflow file could not be read.');
    return answer;
  });
  return (
    <>
      <Message text={plainText(`Workflow file · ${path}`)} tone="text" />
      <State of={file}>
        {(answer) => (
          <>
            {answer.error ? <Message text={plainText(answer.error)} tone="danger" /> : null}
            <CodeText content={answer.text} path={path} focused={focused} />
          </>
        )}
      </State>
    </>
  );
}
