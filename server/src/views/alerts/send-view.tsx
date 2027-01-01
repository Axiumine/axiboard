// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Send": a text and files to the other devices paired with the computer, as the desktop's window: to all of them until
// some are picked, the files walked to with ctrl+o or written one path a line, each that cannot go said.
import { pickTarget, sendProblem, targetNote, type SendTarget, type SendTo } from '@axiboard/shared/send-model';
import { formatBytes } from '@axiboard/shared/usage-chart';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { useState, type ReactNode } from 'react';
import type { ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell, useUnsaved } from '../../ui/hooks';
import { Form, Message, State, type Field, type FormValues } from '../../ui/kit';
import { attempt, useBusy } from '../attempt';
import { useEdits } from '../sessions/options-form';
import { pickFiles } from './pick-files';
import { localFile, uploadFile, type LocalFile } from './sent-files';

const TARGET = 'to:';
/** The lines of files above the form. */
const SHOWN = 5;

/** Who gets it, as the switches say: all, else the ones picked that can receive. */
export function sendTo(values: FormValues, targets: readonly SendTarget[]): SendTo {
  const picked = targets.filter(({ id, ready }) => ready && values[`${TARGET}${id}`] === true).reduce<string[]>((to, { id }) => pickTarget(to, id), []);
  return values['all'] === true ? 'all' : picked;
}

const whole = (path: string): string => (path.startsWith('~/') ? join(homedir(), path.slice(2)) : path);

/** The files written, one on each line, each once. */
export const pathsIn = (text: string): string[] => [
  ...new Set(
    text
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map(whole),
  ),
];

/** The field of the files. What the walk adds gives it a new id, so that it shows it. */
function useFilesField() {
  const [field, setField] = useState({ at: 0, text: '' });
  const id = `files:${field.at}`;
  const write = (text: string): void => setField((was) => ({ ...was, text }));
  const add = (paths: readonly string[]): void => setField((was) => ({ at: was.at + 1, text: pathsIn([was.text, ...paths].join('\n')).join('\n') }));
  return { id, text: field.text, write, add };
}

type Files = ReturnType<typeof useFilesField>;

function fieldsOf(targets: readonly SendTarget[], values: FormValues, files: Files): Field[] {
  const all = values['all'] === true;
  const picks = all ? [] : targets.filter(({ ready }) => ready);
  return [
    { kind: 'text', id: 'text', label: 'Text', value: String(values['text']), multiline: true, placeholder: 'Write something…' },
    { kind: 'text', id: files.id, label: 'Files (the path of one on each line, ctrl+o picks them)', value: files.text, multiline: true },
    { kind: 'switch', id: 'all', label: 'All devices', value: all },
    ...picks.map((target): Field => ({ kind: 'switch', id: `${TARGET}${target.id}`, label: target.name, value: values[`${TARGET}${target.id}`] === true, help: targetNote(target) })),
  ];
}

function FileLines({ files }: Readonly<{ files: readonly LocalFile[] }>): ReactNode {
  // Those that cannot go first: they stop the send.
  const ordered = files.toSorted((a, b) => Number(!a.problem) - Number(!b.problem));
  const rest = ordered.length - SHOWN;
  return (
    <box flexDirection="column" flexShrink={0}>
      {ordered.slice(0, SHOWN).map(({ path, name, size, problem }) => (
        <Message key={path} text={problem || `${name} · ${formatBytes(size)}`} tone={problem ? 'danger' : 'muted'} />
      ))}
      {rest > 0 ? <Message text={`and ${rest} more`} /> : null}
    </box>
  );
}

interface Sending {
  readonly to: SendTo;
  readonly text: string;
  readonly paths: readonly string[];
}

/** Uploads the files, then gives the text and them to who was chosen. */
function useSend(done: () => void): (sending: Sending) => Promise<void> {
  const { link, dialogs, navigation } = useShell();
  return async ({ to, text, paths }) => {
    await attempt(dialogs, async () => {
      const files = await Promise.all(paths.map(localFile));
      const problem = files.find((file) => file.problem)?.problem ?? sendProblem({ to, text, files });
      if (problem) throw new Error(problem);
      const ids: string[] = [];
      for (const file of files) ids.push(await uploadFile(link, file));
      const answer = await link.request('send-notification', { to, text, files: ids });
      if ('error' in answer) throw new Error(answer.error);
      dialogs.notice(`Sent to ${answer.sent} device${answer.sent === 1 ? '' : 's'}`);
      done();
      navigation.close();
    });
  };
}

function useAddKey(focused: boolean, add: Files['add']): void {
  const { link, dialogs } = useShell();
  const walk = async (): Promise<void> => {
    await attempt(dialogs, async () => {
      const paths = await pickFiles(link, dialogs);
      if (paths) add(paths);
    });
  };
  useKeys(focused, [{ key: 'ctrl+o', label: 'add files', run: () => void walk() }]);
}

function SendForm({ targets, focused }: Readonly<{ targets: readonly SendTarget[]; focused: boolean }>): ReactNode {
  const { navigation } = useShell();
  const { values, keep } = useEdits({ text: '', all: true });
  const files = useFilesField();
  const text = String(values['text']);
  const paths = pathsIn(files.text);
  const found = useLoaded(`send-files:${paths.join('\n')}`, () => Promise.all(paths.map(localFile)));
  // Text and paths that did not go yet: leaving asks first.
  const written = `${text}\n${files.text}`;
  const [sent, setSent] = useState('\n');
  const saved = useUnsaved(written === '\n' || written === sent ? null : 'what you wrote to send');
  const send = useSend(() => {
    saved();
    setSent(written);
  });
  const sending = useBusy();
  useAddKey(focused, files.add);
  const change = (all: FormValues, id: string): void => {
    if (id === files.id) files.write(String(all[id]));
    else keep(all, id);
  };
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {targets.length ? null : <Message text="No device is paired yet. Turn on Mobile app access and pair a phone or another computer." />}
      {targets
        .filter(({ ready }) => !ready)
        .map((target) => (
          <Message key={target.id} text={`${target.name}: ${targetNote(target)}`} />
        ))}
      <FileLines files={found.data ?? []} />
      {sending.busy ? <Message text="Sending…" tone="info" /> : null}
      <Form fields={fieldsOf(targets, values, files)} focused={focused} onChange={change} onSubmit={(filled) => void sending.run(() => send({ to: sendTo(filled, targets), text: String(filled['text']), paths }))} onCancel={() => navigation.close()} submitLabel="Send" />
    </box>
  );
}

export function SendView({ focused }: ViewProps): ReactNode {
  const targets = useLoaded('send-targets', (link) => link.request('get-send-targets'));
  return <State of={targets}>{(list) => <SendForm targets={list} focused={focused} />}</State>;
}
