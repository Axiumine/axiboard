// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A long text of an agent, written in the whole view: ctrl+s saves it, escape leaves it.
import type { TextareaRenderable } from '@opentui/core';
import { useRef, useState, type ReactNode } from 'react';
import { useKeys, useMayLeave, useShell, useTyping, useUnsaved } from '../../ui/hooks';
import { Message, useTheme } from '../../ui/kit';

export interface EditorProps {
  readonly title: string;
  readonly initial: string;
  readonly focused: boolean;
  /** True when it was saved: the editor then closes. */
  readonly save: (text: string) => Promise<boolean>;
  readonly close: () => void;
}

export function Editor({ title, initial, focused, save, close }: EditorProps): ReactNode {
  const theme = useTheme();
  const { keysFree } = useShell();
  const live = focused && keysFree;
  const area = useRef<TextareaRenderable>(null);
  const [text, setText] = useState(initial);
  const saved = useUnsaved(text === initial ? null : title.toLowerCase());
  const mayLeave = useMayLeave();
  useTyping(live);
  const store = async (): Promise<void> => {
    if (!(await save(text))) return;
    saved();
    close();
  };
  useKeys(focused, [
    { key: 'ctrl+s', label: 'save', run: () => void store() },
    { key: 'escape', label: 'cancel', run: () => mayLeave(close) },
  ]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={`${title} · ${text.length} characters`} tone="accent" />
      <textarea ref={area} initialValue={initial} focused={live} flexGrow={1} textColor={theme.text} focusedTextColor={theme.text} backgroundColor={theme.surface} focusedBackgroundColor={theme.surface} onContentChange={() => setText(String(area.current?.plainText))} />
    </box>
  );
}
