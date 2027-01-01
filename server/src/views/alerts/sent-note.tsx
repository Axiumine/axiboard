// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What another device sent, as the desktop's window of it: its text whole, to copy, and its files, to save where the
// user wants them. A file is never opened from here.
import type { SentFile, UserNotification } from '@axiboard/shared/notifications-model';
import { formatBytes } from '@axiboard/shared/usage-chart';
import type { ReactNode } from 'react';
import type { KeyBinding } from '../../ui/contract';
import { useKeys, useShell } from '../../ui/hooks';
import { Message, Scroll, useCopy, useTheme } from '../../ui/kit';
import { plainText } from '../../ui/plain-text';
import { useSaveFiles } from './use-download';

const ALL = 'all';

/** One file is saved at once; of several, which one is asked. */
function useSave(files: readonly SentFile[]): () => Promise<void> {
  const { dialogs } = useShell();
  const save = useSaveFiles();
  return async () => {
    const choices = [{ id: ALL, title: 'All of them' }, ...files.map(({ id, name, size }) => ({ id, title: plainText(name), detail: formatBytes(size) }))];
    const picked = files.length === 1 ? ALL : await dialogs.pick({ title: 'Save', choices });
    if (picked !== null) await save(picked === ALL ? files : files.filter((file) => file.id === picked));
  };
}

const fileLine = ({ name, size, gone }: SentFile): string => `${plainText(name)} · ${gone ? 'No longer available' : formatBytes(size)}`;

export function SentNote({ item, focused, back }: Readonly<{ item: UserNotification; focused: boolean; back: () => void }>): ReactNode {
  const theme = useTheme();
  const copy = useCopy();
  const files = item.files ?? [];
  const waiting = files.filter((file) => !file.gone);
  const save = useSave(waiting);
  const keys: KeyBinding[] = [{ key: 'escape', label: 'list', run: back }];
  if (item.body) keys.push({ key: 'c', label: 'copy text', run: () => copy(item.body) });
  if (waiting.length) keys.push({ key: 's', label: 'save', run: () => void save() });
  useKeys(focused, keys);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={plainText(item.title)} tone="accent" />
      <Message text={new Date(item.lastAt).toLocaleString()} />
      <Scroll focused={focused} wrap>
        <text flexShrink={0} fg={theme.text}>
          {plainText(item.body)}
        </text>
      </Scroll>
      {files.map((file) => (
        <Message key={file.id} text={fileLine(file)} tone={file.gone ? 'muted' : 'info'} />
      ))}
    </box>
  );
}
