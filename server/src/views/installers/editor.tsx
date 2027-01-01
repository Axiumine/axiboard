// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The form of an installer: its link, what it does and its category.
import { categoriesOf } from '@axiboard/shared/installers-text';
import type { DeviceInstaller } from '@axiboard/shared/remote/dto-installers';
import { useState, type ReactNode } from 'react';
import { useMayLeave, useShell, useUnsaved } from '../../ui/hooks';
import { Form, Message, type Field, type FormValues } from '../../ui/kit';
import { guarded } from './actions';
import { inputOf, saveInstaller } from './editor-data';

export interface EditorProps {
  /** The entry to change; null for a new one. */
  readonly entry: DeviceInstaller | null;
  readonly installers: readonly DeviceInstaller[];
  readonly focused: boolean;
  /** The category a new entry starts with: the only one the list shows, or none. */
  readonly category: string;
  /** Saved, with the category written, or left. */
  readonly onDone: (saved?: string) => void;
}

function fieldsOf({ entry, installers, category }: Pick<EditorProps, 'entry' | 'installers' | 'category'>): Field[] {
  return [
    { kind: 'text', id: 'url', label: 'Link', value: entry?.url ?? '' },
    { kind: 'text', id: 'description', label: 'Description', value: entry?.description ?? '', multiline: true },
    { kind: 'text', id: 'category', label: 'Category', value: entry?.category ?? category, help: categoriesOf(installers).join(', ') },
  ];
}

export function Editor({ entry, installers, category, focused, onDone }: EditorProps): ReactNode {
  const { link, dialogs } = useShell();
  const fields = fieldsOf({ entry, installers, category });
  const [changed, setChanged] = useState(false);
  // Leaving the form, the view or the program asks first while something typed is not saved.
  const saved = useUnsaved(changed ? 'your changes to an installer' : null);
  const mayLeave = useMayLeave();
  const note = (values: FormValues): void => setChanged(fields.some((field) => values[field.id] !== field.value));
  const submit = (values: FormValues): void =>
    guarded(dialogs, 'Not saved', async () => {
      const input = inputOf(values);
      await saveInstaller(link, entry?.id ?? null, input);
      saved();
      onDone(input.category);
    });
  return (
    <box flexDirection="column" flexGrow={1}>
      <Message text={entry ? `Edit ${entry.name}` : 'Add an installer'} tone="accent" />
      <Form fields={fields} focused={focused} onSubmit={submit} onChange={note} onCancel={() => mayLeave(onDone)} submitLabel="Save" />
    </box>
  );
}
