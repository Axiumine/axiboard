// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A line to write in on demand: "/" goes to it, enter is done with it, escape leaves it. While it is written the keys
// of the list under it are off.
import { useState, type ReactNode } from 'react';
import { useKeys } from '../../ui/hooks';
import { TextField } from '../../ui/text-field';
import { useTheme } from '../../ui/theme';

export interface Written {
  readonly value: string;
  readonly setValue: (value: string) => void;
  readonly writing: boolean;
}

export interface FieldOptions {
  /** What the status line says "/" does. */
  readonly label: string;
  /** Enter, with what is written. */
  readonly onDone?: (value: string) => void;
  /** What is written already. */
  readonly initial?: string | undefined;
}

export function useField(focused: boolean, { label, onDone, initial = '' }: FieldOptions): Written {
  const [value, setValue] = useState(initial);
  const [writing, setWriting] = useState(false);
  const done = (): void => {
    setWriting(false);
    onDone?.(value);
  };
  const keys = writing
    ? [
        { key: 'return', label: 'done', run: done },
        { key: 'escape', label: 'leave', run: () => setWriting(false) },
      ]
    : [{ key: '/', label, run: () => setWriting(true) }];
  useKeys(focused, keys);
  return { value, setValue, writing };
}

export function FieldLine({ title, field, focused, placeholder }: Readonly<{ title: string; field: Written; focused: boolean; placeholder: string }>): ReactNode {
  const theme = useTheme();
  return (
    <box height={1} flexShrink={0} flexDirection="row" paddingLeft={1}>
      <text flexShrink={0} fg={theme.muted}>{`${title}: `}</text>
      <TextField value={field.value} onChange={field.setValue} focused={focused && field.writing} placeholder={placeholder} />
    </box>
  );
}
