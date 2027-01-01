// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A line to write in on demand: its key goes to it, enter is done with it, escape leaves it. While it is written the keys
// of the list under it are off. What it holds is the view's, which keeps it.
import { useState, type ReactNode } from 'react';
import { useKeys } from '../../ui/hooks';
import { TextField } from '../../ui/text-field';
import { useTheme } from '../../ui/theme';

export interface Written {
  readonly value: string;
  readonly change: (value: string) => void;
  readonly writing: boolean;
}

export interface FieldOptions {
  /** The key that goes to the field, and what the status line says it does. */
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly change: (value: string) => void;
  /** Enter, with what is written. */
  readonly done: (value: string) => void;
}

export function useField(focused: boolean, { key, label, value, change, done }: FieldOptions): Written {
  const [writing, setWriting] = useState(false);
  const finish = (): void => {
    setWriting(false);
    done(value);
  };
  const keys = writing
    ? [
        { key: 'return', label: 'done', run: finish },
        { key: 'escape', label: 'leave', run: () => setWriting(false) },
      ]
    : [{ key, label, run: () => setWriting(true) }];
  useKeys(focused, keys);
  return { value, change, writing };
}

export function FieldLine({ title, field, focused, placeholder }: Readonly<{ title: string; field: Written; focused: boolean; placeholder: string }>): ReactNode {
  const theme = useTheme();
  return (
    <box height={1} flexShrink={0} flexDirection="row" paddingLeft={1}>
      <text flexShrink={0} fg={theme.muted}>{`${title}: `}</text>
      <TextField value={field.value} onChange={field.change} focused={focused && field.writing} placeholder={placeholder} />
    </box>
  );
}
