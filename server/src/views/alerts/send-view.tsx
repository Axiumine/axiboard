// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Send": a text and files to the other devices paired with the computer.
import { pickTarget, sendProblem, targetNote, type SendTarget, type SendTo } from '@axiboard/shared/send-model';
import { useState, type ReactNode } from 'react';
import type { ViewProps } from '../../ui/contract';
import { useLoaded, useShell, useUnsaved } from '../../ui/hooks';
import { Form, Message, State, type Field, type FormValues } from '../../ui/kit';
import { attempt } from '../attempt';
import { localFile, uploadFile } from './sent-files';

const TARGET = 'to:';

/** Who gets it, as the switches say. */
export function sendTo(values: FormValues, targets: readonly SendTarget[]): SendTo {
  const chosen = targets.filter(({ id }) => values[`${TARGET}${id}`] === true).reduce<string[]>((to, { id }) => pickTarget(to, id), []);
  const to: SendTo = values['all'] === true ? 'all' : chosen;
  return to;
}

export const pathsIn = (text: string): string[] =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

function fieldsOf(targets: readonly SendTarget[], values: FormValues): Field[] {
  return [
    { kind: 'text', id: 'text', label: 'Text', value: String(values['text']), multiline: true, placeholder: 'Write something…' },
    { kind: 'text', id: 'files', label: 'Files (the path of one on each line)', value: String(values['files']), multiline: true },
    { kind: 'switch', id: 'all', label: 'All devices', value: values['all'] === true },
    ...targets.map((target): Field => ({ kind: 'switch', id: `${TARGET}${target.id}`, label: target.name, value: values[`${TARGET}${target.id}`] === true, help: targetNote(target) })),
  ];
}

/** Uploads the files, then gives the text and them to who was chosen. */
function useSend(targets: readonly SendTarget[], done: (values: FormValues) => void) {
  const { link, dialogs, navigation } = useShell();
  return async (values: FormValues): Promise<void> => {
    await attempt(dialogs, async () => {
      const to = sendTo(values, targets);
      const text = String(values['text']);
      const files = await Promise.all(pathsIn(String(values['files'])).map(localFile));
      const problem = sendProblem({ to, text, files });
      if (problem) throw new Error(problem);
      const ids: string[] = [];
      for (const file of files) ids.push(await uploadFile(link, file));
      const answer = await link.request('send-notification', { to, text, files: ids });
      if ('error' in answer) throw new Error(answer.error);
      dialogs.notice(`Sent to ${answer.sent} device${answer.sent === 1 ? '' : 's'}`);
      done(values);
      navigation.close();
    });
  };
}

function SendForm({ targets, focused }: Readonly<{ targets: readonly SendTarget[]; focused: boolean }>): ReactNode {
  const { navigation } = useShell();
  const [values, setValues] = useState<FormValues>({ text: '', files: '' });
  const [sent, setSent] = useState<FormValues>(values);
  // Text and paths that did not go yet: leaving asks first.
  const written = `${String(values['text'])}${String(values['files'])}`;
  const gone = values['text'] === sent['text'] && values['files'] === sent['files'];
  const saved = useUnsaved(written && !gone ? 'what you wrote to send' : null);
  const send = useSend(targets, (filled) => {
    saved();
    setSent(filled);
  });
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {targets.length ? null : <Message text="No other device is paired with this computer." />}
      <Form fields={fieldsOf(targets, values)} focused={focused} onChange={setValues} onSubmit={(filled) => void send(filled)} onCancel={() => navigation.close()} submitLabel="Send" />
    </box>
  );
}

export function SendView({ focused }: ViewProps): ReactNode {
  const targets = useLoaded('send-targets', (link) => link.request('get-send-targets'));
  return <State of={targets}>{(list) => <SendForm targets={list} focused={focused} />}</State>;
}
