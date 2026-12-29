// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge queue of a project whose queue is off: what it does, what turning it on meets, and turning it on.
import { useState, type ReactNode } from 'react';
import { canTurnOn, gateText, landingChoices, NO_BRANCH, NO_REPOSITORY, QUEUE_INTRO, sharedText, turnOnEffects } from '@axiboard/shared/merge-queue-text';
import type { MergeQueueRepositoryDto, MergeQueueSetupDto, MergeQueueStateDto, QueueLanding } from '@axiboard/shared/remote/dto-merge-queue';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Form, Message, Scroll, State, type Field, type FormValues } from '../../ui/kit';
import { useChange } from '../forges/hooks';
import { folderName } from '../forges/text';
import { succeeded } from './queue-data';

const MISSING = 'The queue needs a program that is not installed on this computer (git-mq). Install it with the Installers view, or run this in a terminal:';

function Facts({ repository, landing, setup }: Readonly<{ repository: MergeQueueRepositoryDto; landing: QueueLanding; setup: MergeQueueSetupDto }>): ReactNode {
  const gate = gateText(repository, 'this computer');
  const shared = sharedText(repository, landing);
  const effects = turnOnEffects(repository, landing, setup.integrationBranch);
  return (
    <>
      <Message text={gate.text} tone={gate.code === null ? 'danger' : 'muted'} />
      {gate.code === null ? null : <Message text={gate.code} tone="text" />}
      {shared === null ? null : <Message text={shared} tone="warning" />}
      {repository.branch === null ? <Message text={NO_BRANCH} tone="danger" /> : null}
      <Message text="Before you turn it on" tone="text" />
      {effects.map((line) => (
        <Message key={line} text={`•  ${line}`} />
      ))}
    </>
  );
}

interface SetupProps {
  readonly projectId: string;
  readonly setup: MergeQueueSetupDto;
  readonly focused: boolean;
  readonly onTurnedOn: (warnings: readonly string[]) => void;
}

function fieldsOf(setup: MergeQueueSetupDto, repository: MergeQueueRepositoryDto, landing: QueueLanding): Field[] {
  const landings = landingChoices(repository, setup.integrationBranch).map((one) => ({ id: one.landing, title: one.label }));
  const repositories = setup.repositories.map(({ root }) => ({ id: root, title: folderName(root) }));
  return [...(repositories.length > 1 ? [{ kind: 'choice' as const, id: 'repository', label: 'Repository', value: repository.root, choices: repositories }] : []), { kind: 'choice', id: 'landing', label: 'How commits land', value: landing, choices: landings }];
}

/** The repository, how its commits land, and what turning it on does there. */
function SetupForm({ projectId, setup, focused, onTurnedOn }: SetupProps): ReactNode {
  const { link, dialogs } = useShell();
  const change = useChange();
  const [root, setRoot] = useState('');
  const [picked, setPicked] = useState<QueueLanding | null>(null);
  const repository = setup.repositories.find((one) => one.root === root) ?? setup.repositories[0];
  if (!repository) return <Message text={NO_REPOSITORY} />;
  // What was chosen, else what a project that has the queue on already chose, else by itself.
  const landing = picked ?? repository.shared?.landing ?? 'direct';
  const turnOn = async (): Promise<void> => {
    if (!canTurnOn(repository)) {
      dialogs.notice(repository.branch === null ? NO_BRANCH : gateText(repository, 'this computer').text, 'error');
      return;
    }
    await change.send(
      async () => {
        const answer = await link.request('activate-merge-queue', projectId, { repository: repository.root, landing });
        if ('warnings' in answer) onTurnedOn(answer.warnings);
        return answer;
      },
      'The merge queue is on.',
      'The queue was not turned on.',
    );
  };
  // The form gives every field each time: only the one the user changed is a choice of theirs. Another repository has
  // its own way of landing, shared with the projects that have its queue on, so what was picked for the last one goes.
  const choose = (values: FormValues, id: string): void => {
    if (id === 'repository') {
      setRoot(String(values['repository']));
      setPicked(null);
      return;
    }
    const chosen = landingChoices(repository, setup.integrationBranch).find((one) => one.landing === values['landing']);
    if (chosen) setPicked(chosen.landing);
  };
  return (
    <>
      {setup.repositories.length < 2 ? <Message text={`Repository: ${repository.root}`} /> : null}
      <box flexDirection="column" flexShrink={0} height={setup.repositories.length > 1 ? 8 : 5}>
        <Form key={repository.root} fields={fieldsOf(setup, repository, landing)} focused={focused} onChange={choose} submitLabel="Turn on the merge queue" onSubmit={() => void turnOn()} />
      </box>
      <Scroll focused={false}>
        <Facts repository={repository} landing={landing} setup={setup} />
      </Scroll>
    </>
  );
}

function Setup({ projectId, focused, onTurnedOn }: Readonly<Omit<SetupProps, 'setup'>>): ReactNode {
  const setup = useLoaded(`queue-setup ${projectId}`, async (link) => succeeded(await link.request('get-merge-queue-setup', projectId)));
  useKeys(focused, [{ key: 'ctrl+r', label: 'check again', run: setup.reload }]);
  return (
    <State of={setup}>
      {(data) =>
        data.installed ? (
          <SetupForm projectId={projectId} setup={data} focused={focused} onTurnedOn={onTurnedOn} />
        ) : (
          <>
            <Message text={MISSING} />
            <Message text={data.installCommand} tone="text" />
          </>
        )
      }
    </State>
  );
}

export function QueueGate({ projectId, state, focused, onTurnedOn }: Readonly<{ projectId: string; state: MergeQueueStateDto; focused: boolean; onTurnedOn: (warnings: readonly string[]) => void }>): ReactNode {
  return (
    <>
      <Message text="Merge queue" tone="text" />
      <Message text={QUEUE_INTRO} />
      {state.unsupported === null ? <Setup projectId={projectId} focused={focused} onTurnedOn={onTurnedOn} /> : <Message text={state.unsupported} tone="warning" />}
    </>
  );
}
