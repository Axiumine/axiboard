// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › CLIs › Other CLIs: a CLI added or changed, by its name and the command that starts it. The command is saved
// on this computer alone. What is refused is said, and what was written stays in the form.
import type { ReactNode } from 'react';
import { COMMAND_HELP, type SavedCli } from '../../../../src/common/other-clis';
import { attempt } from '../../ui/attempt';
import type { ViewProps } from '../../ui/contract';
import { useLoaded, useShell } from '../../ui/hooks';
import { Form, Message, State, type Field, type FormValues } from '../../ui/kit';
import { useBusy } from '../attempt';
import { OTHER_EVENTS, readOtherClis } from '../sessions/other-clis';

interface CliFormProps {
  /** null adds one. */
  readonly id: string | null;
  readonly cli: SavedCli | undefined;
  readonly focused: boolean;
}

function CliForm({ id, cli, focused }: CliFormProps): ReactNode {
  const { link, dialogs, navigation } = useShell();
  // One press, one CLI, however long the computer takes.
  const saving = useBusy();
  const save = (values: FormValues): Promise<boolean> =>
    attempt(dialogs, async () => {
      const answer = await link.computer('save-other-cli', id, { name: String(values['name']), command: String(values['command']) });
      if ('error' in answer) throw new Error(answer.error);
      navigation.close();
    });
  const fields: Field[] = [
    { kind: 'text', id: 'name', label: 'Name', value: cli?.name ?? '' },
    { kind: 'text', id: 'command', label: 'Command', value: cli?.command ?? '', help: COMMAND_HELP.join(' ') },
  ];
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={id === null ? 'Add a CLI' : 'Edit the CLI'} tone="accent" />
      <Form fields={fields} focused={focused} onSubmit={(values) => void saving.run(() => save(values))} onCancel={() => navigation.close()} submitLabel={id === null ? 'Add' : 'Save'} />
    </box>
  );
}

export function CliView({ target, focused }: ViewProps): ReactNode {
  const id = target.focusOn?.['id'] ?? null;
  const loaded = useLoaded('other-cli-form', readOtherClis, OTHER_EVENTS);
  return <State of={loaded}>{(clis) => <CliForm id={id} cli={clis.find((one) => one.id === id)} focused={focused} />}</State>;
}
