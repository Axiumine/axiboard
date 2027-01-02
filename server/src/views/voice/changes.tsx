// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The last things the voice did in Axiboard, with Undo where there is a way back, as the desktop's panel lists them. A
// letter alone undoes nothing: it asks first.
import type { SessionChangeDto } from '@axiboard/shared/remote/dto-session-extras';
import { originId } from '@axiboard/shared/session-origin';
import { useState, type ReactNode } from 'react';
import { within } from '../../ui/cursor';
import { useKeys, useLoaded, useShell, type Loaded } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { useTheme } from '../../ui/theme';
import { attempt } from '../attempt';

const VOICE = originId('voice');
const SHOWN = 5;

export function useVoiceChanges(): Loaded<SessionChangeDto[]> {
  return useLoaded('voice-changes', (link) => (link.has('get-session-changes') ? link.request('get-session-changes', VOICE) : Promise.resolve([])), ['session-changes-changed']);
}

export const shownChanges = (changes: readonly SessionChangeDto[] | undefined): readonly SessionChangeDto[] => changes?.slice(0, SHOWN) ?? [];

function useUndo(reload: () => void): (change: SessionChangeDto) => Promise<void> {
  const { link, dialogs } = useShell();
  return async (change) => {
    if (!(await dialogs.confirm({ title: 'Undo this change?', text: plainText(change.what), yes: 'Undo', danger: true }))) return;
    await attempt(dialogs, () => link.request('undo-session-change', VOICE, change.id));
    reload();
  };
}

const lineOf = ({ what, at, undoneAt }: SessionChangeDto): string => `${plainText(what)} · ${undoneAt === null ? new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Undone'}`;

interface ChangesProps {
  readonly changes: readonly SessionChangeDto[];
  readonly reload: () => void;
  /** It has the cursor. */
  readonly focused: boolean;
  /** "u" undoes the one under the cursor, from any part of the view but the field. */
  readonly undoes: boolean;
  readonly onPress: () => void;
}

export function Changes({ changes, reload, focused, undoes, onPress }: ChangesProps): ReactNode {
  const theme = useTheme();
  const [at, setAt] = useState(0);
  const cursor = within(at, changes.length);
  const current = changes[cursor];
  const undo = useUndo(reload);
  const move = (by: number) => (): void => setAt(within(cursor + by, changes.length));
  useKeys(focused, [
    { key: 'up', label: 'move', run: move(-1) },
    { key: 'down', label: 'move', run: move(1) },
    { key: 'k', run: move(-1) },
    { key: 'j', run: move(1) },
  ]);
  useKeys(undoes, current?.canUndo ? [{ key: 'u', label: 'undo', run: () => void undo(current) }] : []);
  if (!changes.length) return null;
  return (
    <box flexDirection="column" flexShrink={0} paddingLeft={1} onMouseDown={onPress}>
      <text fg={theme.accent}>Done by voice</text>
      {changes.map((change, index) => (
        <text key={change.id} fg={focused && index === cursor ? theme.selectedText : theme.text} bg={focused && index === cursor ? theme.selected : 'transparent'} wrapMode="none" truncate>
          {`${index === cursor ? '›' : ' '} ${lineOf(change)}`}
        </text>
      ))}
    </box>
  );
}
