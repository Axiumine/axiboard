// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Filter by title" over the queue's lists: / writes it, enter keeps it and gives the keys back to the list, escape
// clears it.
import { FILTER_PLACEHOLDER } from '@axiboard/shared/factory-queue-lists';
import { useState, type ReactNode } from 'react';
import type { KeyBinding } from '../../ui/contract';
import { useHoldsEscape } from '../../ui/hooks';
import { TextField } from '../../ui/text-field';
import { useTheme } from '../../ui/theme';

export interface TitleFilter {
  readonly text: string;
  readonly writing: boolean;
  /** / to write it, enter and escape while it is there. */
  readonly keys: readonly KeyBinding[];
  readonly field: ReactNode;
}

function FilterField({ text, onChange, focused }: Readonly<{ text: string; onChange: (text: string) => void; focused: boolean }>): ReactNode {
  const theme = useTheme();
  return (
    <box height={1} flexShrink={0} flexDirection="row">
      <text flexShrink={0} fg={theme.accent}>
        {'/ '}
      </text>
      <TextField value={text} onChange={onChange} focused={focused} placeholder={FILTER_PLACEHOLDER} />
    </box>
  );
}

/** `back` is what escape does with no filter there. */
export function useTitleFilter(focused: boolean, back: () => void): TitleFilter {
  const [text, setText] = useState('');
  const [writing, setWriting] = useState(false);
  const there = writing || text !== '';
  useHoldsEscape(focused && there);
  const clear = (): void => {
    setText('');
    setWriting(false);
  };
  const keys: KeyBinding[] = [{ key: 'escape', label: there ? 'clear' : 'jobs', run: there ? clear : back }, writing ? { key: 'return', label: 'keep filter', run: () => setWriting(false) } : { key: '/', label: 'filter', run: () => setWriting(true) }];
  const field = there ? <FilterField text={text} onChange={setText} focused={focused && writing} /> : null;
  return { text, writing, keys, field };
}
