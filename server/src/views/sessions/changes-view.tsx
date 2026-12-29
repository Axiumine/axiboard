// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session changed in Axiboard with its tools: when, what, the values before and after, and Undo for what can
// still be undone.
import type { SessionChangeDto } from '@axiboard/shared/remote/dto-session-extras';
import { useState, type ReactNode } from 'react';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, Scroll, State, useTheme, type ListRow } from '../../ui/kit';
import { attempt } from '../attempt';
import { sessionOf } from '../../ui/target';

const changeRow = (change: SessionChangeDto): ListRow => ({ title: change.what, detail: `${new Date(change.at).toLocaleString()}${change.undoneAt === null ? '' : ' · Undone'}`, mark: change.undoneAt === null ? '•' : '↶', tone: change.undoneAt === null ? 'text' : 'muted' });

function Values({ change }: Readonly<{ change: SessionChangeDto }>): ReactNode {
  const theme = useTheme();
  return (
    <Scroll focused={false}>
      <box flexDirection="column" flexShrink={0} paddingLeft={1}>
        {change.before.map((line, at) => (
          <text key={`-${at}`} fg={theme.danger}>{`- ${line}`}</text>
        ))}
        {change.after.map((line, at) => (
          <text key={`+${at}`} fg={theme.ok}>{`+ ${line}`}</text>
        ))}
      </box>
    </Scroll>
  );
}

/** Asks, then undoes; what the computer refuses is said. */
function useUndo(sessionId: string, reload: () => void) {
  const { link, dialogs } = useShell();
  return async (change: SessionChangeDto): Promise<void> => {
    if (!(await dialogs.confirm({ title: 'Undo this change?', text: change.what, yes: 'Undo', danger: true }))) return;
    await attempt(dialogs, () => link.request('undo-session-change', sessionId, change.id));
    reload();
  };
}

export function ChangesView({ target, focused }: ViewProps): ReactNode {
  const sessionId = sessionOf(target);
  const loaded = useLoaded(`changes:${sessionId}`, (link) => link.request('get-session-changes', sessionId), ['session-changes-changed']);
  const undo = useUndo(sessionId, loaded.reload);
  const [selected, setSelected] = useState<number | null>(null);
  const change = loaded.data?.find(({ id }) => id === selected) ?? loaded.data?.[0];
  const keys: KeyBinding[] = change?.canUndo ? [{ key: 'u', label: 'undo', run: () => void undo(change) }] : [];
  useKeys(focused, keys);
  return (
    <State of={loaded} empty="Nothing to show.">
      {(changes) => (
        <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
          <List items={changes} keyOf={(one) => String(one.id)} row={changeRow} focused={focused} onSelect={(one) => setSelected(one.id)} />
          {changes
            .filter((one) => one.id === change?.id)
            .map((one) => (
              <Values key={one.id} change={one} />
            ))}
        </box>
      )}
    </State>
  );
}
