// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where something is typed to the voice. An answer counts from when it was begun: one begun before a list or a question
// was there is not one to it. What is typed stays in this field alone: no draft, no preference, no file keeps it.
import { useRef, useState, type ReactNode } from 'react';
import { useKeys } from '../../ui/hooks';
import { TextField } from '../../ui/text-field';
import { useTheme } from '../../ui/theme';

interface SayFieldProps {
  readonly focused: boolean;
  /** Sends what was typed, begun at `startedAt`; the field is empty again at once, whatever it takes. */
  readonly onSay: (text: string, startedAt: number) => void;
  readonly onPress: () => void;
}

export function SayField({ focused, onSay, onPress }: SayFieldProps): ReactNode {
  const theme = useTheme();
  const [text, setText] = useState('');
  /** When the first character of what is there was typed; 0 while the field is empty. */
  const startedAt = useRef(0);
  const change = (next: string): void => {
    startedAt.current = next ? startedAt.current || Date.now() : 0;
    setText(next);
  };
  const send = (): void => {
    if (!text.trim()) return;
    onSay(text, startedAt.current);
    change('');
  };
  useKeys(focused, [{ key: 'return', label: 'send', run: send }]);
  return (
    <box height={1} flexShrink={0} flexDirection="row" onMouseDown={onPress}>
      <text flexShrink={0} fg={theme.accent}>
        {'› '}
      </text>
      <TextField value={text} onChange={change} focused={focused} placeholder="Tell Axiboard what to do" />
    </box>
  );
}
