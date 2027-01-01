// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A job: where it is, what ran, its files and its live log, and what the user can do to it.
import { type ComposerMode } from '@axiboard/shared/factory-job-actions';
import { detailOf, detailRequest, fileView, namesView, takesMessages, type DetailButton } from '@axiboard/shared/factory-job-detail';
import { buttonRequest, composerOf, inboxRow, wordsRequest } from '@axiboard/shared/factory-jobs-rows';
import type { FullState } from '@axiboard/shared/factory-run-view';
import type { FactoryJobDto } from '@axiboard/shared/remote/dto-factory';
import { useState, type ReactNode } from 'react';
import { attempt } from '../../ui/attempt';
import type { KeyBinding } from '../../ui/contract';
import { messageOf, useKeys, useShell, type Shell } from '../../ui/hooks';
import { LogText } from '../../ui/log-text';
import { MarkdownText } from '../../ui/markdown-text';
import { Prepared, usePrepared, type Yes } from '../../ui/prepared';
import { Scroll } from '../../ui/scroll';
import { Message } from '../../ui/state';
import { StyledLines } from '../../ui/styled-lines';
import { VIEW_IDS } from '../links';
import { ACTION_KEYS, jobLines } from './job-model';
import { send } from './send';
import { fileReader, useLiveLog } from './use-live-log';

export interface JobProps {
  readonly projectId: string;
  readonly job: FactoryJobDto;
  readonly state: FullState;
  readonly focused: boolean;
  readonly onBack: () => void;
}

interface Opened {
  readonly name: string;
  readonly text: string;
  readonly markdown: boolean;
}

/**
 * Asks for the words a button needs, then sends them; a rejection asks no second time, its words are the yes. What the
 * engine refuses is asked again with the words still there, and why.
 */
export async function say({ link, dialogs }: Pick<Shell, 'link' | 'dialogs'>, { projectId, job }: Pick<JobProps, 'projectId' | 'job'>, mode: ComposerMode): Promise<void> {
  const composer = composerOf(mode);
  const asked = composer.message ?? composer.confirm;
  let label = asked;
  let initial = '';
  for (;;) {
    const text = await dialogs.prompt({ title: composer.title, label, initial, multiline: true });
    if (!text?.trim()) return;
    try {
      await send(link, projectId, wordsRequest(job, mode, text));
      return;
    } catch (error) {
      label = `${messageOf(error)} — ${asked}`;
      initial = text;
    }
  }
}

async function press(shell: Shell, props: JobProps, button: DetailButton): Promise<void> {
  const { projectId, job } = props;
  if (button.mode) return say(shell, props, button.mode);
  if (button.action === 'stop' && !(await shell.dialogs.confirm({ title: button.label, text: 'Stop this job?', yes: button.label, danger: true }))) return;
  const direct = detailRequest(job, button.action);
  if (direct) await send(shell.link, projectId, direct);
}

/** What a job that waits can be answered with, besides the buttons of its screen. What lets agents run is a key and Enter. */
function inboxKeys(shell: Shell, props: JobProps, { run, prepared }: { run: (work: () => Promise<unknown>) => () => void; prepared: Yes }): KeyBinding[] {
  const { job, projectId } = props;
  if (job.stage !== 'needs-info' && job.stage !== 'needs-human') return [];
  const row = inboxRow(job);
  return row.buttons.flatMap(({ action, label, mode }): KeyBinding[] => {
    if (action === 'answer') return [{ key: 'a', label: label.toLowerCase(), run: run(() => say(shell, props, 'answer')) }];
    if (action === 'changes' && mode) return [{ key: 'c', label: label.toLowerCase(), run: run(() => say(shell, props, mode)) }];
    const direct = buttonRequest(job, action);
    return action === 'approve-spec' && direct
      ? [
          {
            key: 'y',
            label: label.toLowerCase(),
            run: () =>
              prepared.prepare(
                `${label}?`,
                run(() => send(shell.link, projectId, direct)),
              ),
          },
        ]
      : [];
  });
}

async function pickFile({ link, dialogs }: Shell, { projectId, job }: JobProps): Promise<Opened | null> {
  const read = fileReader(link, projectId, job.id);
  const names = namesView(await read(''));
  if (names.kind === 'note') {
    dialogs.notice(names.text, names.error ? 'error' : 'info');
    return null;
  }
  const name = await dialogs.pick({ title: 'Files of the job', choices: names.names.map((one) => ({ id: one, title: one })) });
  if (name === null) return null;
  const shown = fileView(name, await read(name));
  if (shown.kind === 'note') return { name, text: shown.text, markdown: false };
  return { name, text: shown.cut ? `${shown.cut}\n${shown.text}` : shown.text, markdown: shown.markdown };
}

function useJobKeys(props: JobProps, { opened, setOpened }: { opened: Opened | null; setOpened: (file: Opened | null) => void }): Yes {
  const shell = useShell();
  const { job, state, focused, onBack, projectId } = props;
  const run = (work: () => Promise<unknown>) => (): void => void attempt(shell.dialogs, work);
  const detail = detailOf(job, takesMessages(state));
  const prepared = usePrepared(`${job.id}\n${job.stage}`, focused && !opened);
  const inbox = inboxKeys(shell, props, { run, prepared });
  const taken = new Set(inbox.map((one) => one.key));
  const actionKey = (button: DetailButton): KeyBinding => {
    const pressed = run(() => press(shell, props, button));
    // A retry sets the agents to work at once.
    return { key: ACTION_KEYS[button.action], label: button.label.toLowerCase(), run: button.action === 'retry' ? () => prepared.prepare(`${button.label}?`, pressed) : pressed };
  };
  const actions = detail.buttons.map(actionKey).filter((one) => !taken.has(one.key));
  const session = detail.sessionId;
  useKeys(focused, [
    { key: 'escape', label: opened ? 'close file' : 'jobs', run: () => (opened ? setOpened(null) : onBack()) },
    { key: 'v', label: 'files', run: run(async () => setOpened((await pickFile(shell, props)) ?? opened)) },
    ...(session ? [{ key: 'o', label: 'session', run: () => shell.navigation.open(VIEW_IDS.session, { projectId, sessionId: session }) }] : []),
    ...inbox,
    ...actions,
  ]);
  return prepared;
}

function Body({ props, opened }: { readonly props: JobProps; readonly opened: Opened | null }): ReactNode {
  const { projectId, job, state, focused } = props;
  const log = useLiveLog(projectId, job, focused && !opened);
  if (opened) return opened.markdown ? <MarkdownText content={opened.text} focused={focused} /> : <LogText text={opened.text} focused={focused} />;
  const question = job.stage === 'needs-info' || job.stage === 'needs-human' || job.stage === 'pr-ready' ? inboxRow(job).question : undefined;
  const lines = jobLines(detailOf(job, takesMessages(state)), question);
  if (!job.active) {
    return (
      <Scroll focused={focused}>
        <StyledLines lines={lines} />
      </Scroll>
    );
  }
  return (
    <box flexDirection="column" flexGrow={1}>
      <box flexDirection="column" flexShrink={1} overflow="hidden">
        <StyledLines lines={lines} />
      </box>
      <Message text="Live log" tone="accent" />
      <LogText text={log} focused={focused} />
    </box>
  );
}

export function JobScreen(props: JobProps): ReactNode {
  const [opened, setOpened] = useState<Opened | null>(null);
  const prepared = useJobKeys(props, { opened, setOpened });
  return (
    <box flexDirection="column" flexGrow={1} paddingLeft={1}>
      {opened ? <Message text={opened.name} tone="accent" /> : null}
      <Prepared yes={prepared} />
      <Body props={props} opened={opened} />
    </box>
  );
}
