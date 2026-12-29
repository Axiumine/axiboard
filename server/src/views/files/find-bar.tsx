// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Find in the file, with Replace.
import { useState, type ReactNode } from 'react';
import type { KeyBinding } from '../../ui/contract';
import { useKeys } from '../../ui/hooks';
import { TextField, useTheme } from '../../ui/kit';
import type { Find } from './use-find';

const TOGGLES = [
  { key: 'alt+c', option: 'matchCase', label: 'Aa' },
  { key: 'alt+w', option: 'wholeWord', label: 'word' },
  { key: 'alt+r', option: 'isRegex', label: '.*' },
  { key: 'alt+p', option: 'preserveCase', label: 'AB' },
] as const;

function barKeys(find: Find, bar: { replacing: boolean; field: 'find' | 'replace'; show: () => void; swap: () => void; close: () => void }): KeyBinding[] {
  const keys: KeyBinding[] = [
    { key: 'return', label: 'next', run: () => find.step(1) },
    { key: 'down', run: () => find.step(1) },
    { key: 'up', label: 'previous', run: () => find.step(-1) },
    { key: 'escape', label: 'close', run: bar.close },
    { key: 'ctrl+r', label: bar.replacing ? 'replace' : 'show replace', run: bar.replacing ? find.replaceOne : bar.show },
  ];
  // Not ctrl+a: in a field it goes to the start of the line.
  if (bar.replacing) keys.push({ key: 'tab', label: 'other field', run: bar.swap }, { key: 'alt+a', label: 'replace all', run: find.replaceAll });
  for (const { key, option } of TOGGLES) keys.push({ key, run: () => find.set({ [option]: !find.options[option] }) });
  return keys;
}

export function FindBar({ find, focused, close }: Readonly<{ find: Find; focused: boolean; close: () => void }>): ReactNode {
  const theme = useTheme();
  const [replacing, setReplacing] = useState(false);
  const [field, setField] = useState<'find' | 'replace'>('find');
  const show = (): void => {
    setReplacing(true);
    setField('replace');
  };
  useKeys(focused, barKeys(find, { replacing, field, show, swap: () => setField((was) => (was === 'find' ? 'replace' : 'find')), close }));
  return (
    <box flexDirection="column" flexShrink={0}>
      <box flexDirection="row">
        <text fg={theme.muted} flexShrink={0}>
          {'Find    '}
        </text>
        <TextField value={find.options.query} onChange={(query) => find.set({ query })} focused={focused && field === 'find'} />
        <text fg={theme.muted} flexShrink={0}>{` ${find.count} `}</text>
        {TOGGLES.map(({ option, label }) => (
          <text key={option} flexShrink={0} fg={find.options[option] ? theme.accent : theme.muted} onMouseDown={() => find.set({ [option]: !find.options[option] })}>
            {find.options[option] ? `[${label}] ` : ` ${label}  `}
          </text>
        ))}
      </box>
      {replacing ? (
        <box flexDirection="row">
          <text fg={theme.muted} flexShrink={0}>
            {'Replace '}
          </text>
          <TextField value={find.replace} onChange={find.setReplace} focused={focused && field === 'replace'} />
        </box>
      ) : null}
    </box>
  );
}
