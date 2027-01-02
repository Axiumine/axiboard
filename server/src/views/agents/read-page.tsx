// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Something to read before it is decided on: wrapped lines, and the files it brings, each read on its own. Every text
// is drawn as it is, without control characters: what would be hidden by Markdown shows too.
import { useState, type ReactNode } from 'react';
import type { KeyBinding } from '../../ui/contract';
import { useKeys, useShell } from '../../ui/hooks';
import { Message, plainText, Scroll, useTheme } from '../../ui/kit';
import { plainLines, sourceText } from '../../ui/plain-text';
import { SetInText } from '../../ui/read-text';
import { StyledLines, type Line } from '../../ui/styled-lines';
import { attempt } from '../attempt';

export interface Readable {
  readonly id: string;
  readonly title: string;
  readonly read: () => string | Promise<string>;
}

interface Opened {
  readonly title: string;
  readonly text: string;
}

/** One text, whole. `setIn`: its lines that are set in go on set in (ui/read-text.tsx). */
export function PlainDetail({ title, text, focused, close, setIn = false }: Readonly<Opened & { focused: boolean; close: () => void; setIn?: boolean }>): ReactNode {
  const theme = useTheme();
  useKeys(focused, [{ key: 'escape', label: 'back', run: close }]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={plainText(title)} tone="accent" />
      <Scroll focused={focused} wrap>
        {setIn ? (
          <SetInText text={sourceText(text)} color={theme.text} />
        ) : (
          <text fg={theme.text} flexShrink={0} wrapMode="word">
            {sourceText(text)}
          </text>
        )}
      </Scroll>
    </box>
  );
}

interface ReadPageProps {
  readonly lines: readonly Line[];
  readonly files: readonly Readable[];
  readonly focused: boolean;
  readonly keys?: readonly KeyBinding[];
}

export function ReadPage({ lines, files, focused, keys = [] }: ReadPageProps): ReactNode {
  const { dialogs } = useShell();
  const [opened, setOpened] = useState<Opened | null>(null);
  const read = async (): Promise<void> => {
    const picked = await dialogs.pick({ title: 'Read a file', choices: files.map(({ id, title }) => ({ id, title: plainText(title) })) });
    const file = files.find((one) => one.id === picked);
    if (file) await attempt(dialogs, async () => setOpened({ title: file.title, text: await file.read() }));
  };
  const reading = files.length ? [{ key: 'f', label: 'read a file', run: () => void read() }] : [];
  useKeys(focused && !opened, [...keys, ...reading]);
  if (opened) return <PlainDetail {...opened} focused={focused} close={() => setOpened(null)} />;
  return (
    <Scroll focused={focused} wrap>
      <StyledLines lines={plainLines(lines)} />
    </Scroll>
  );
}
