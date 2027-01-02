// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Shortcuts: every command with its keys, recorded as they are pressed, removed, or put back, one or all;
// and the prefix key. Enter or a right click on a command offers what can be done with it.
import { useContext, useState, type ReactNode } from 'react';
import type { Dialogs, KeyBinding, ViewProps } from '../../ui/contract';
import { useDesktopShortcuts } from '../../ui/desktop-keys';
import { useKeys, useShell } from '../../ui/hooks';
import { useHost } from '../../ui/host';
import { keyLabel } from '../../ui/key-store';
import { List, type ListRow } from '../../ui/list';
import { SHORTCUTS } from '../../ui/commands';
import { PreferencesContext, usePreference } from '../../ui/preferences';
import { PREFIX } from '../../ui/prefix';
import { askPrefix } from '../../ui/shortcuts-dialog';
import { Message } from '../../ui/state';
import { removeKeys, resetAll, resetKeys, setAfterPrefix, setAlone, type KeysDeps } from './change';
import { Recorder } from './recorder';
import { keysText, PREFIX_ROW, shortcutRows, type CommandRow, type Kept, type Row } from './rows';

const ROWS = shortcutRows();

const NOTE = "A key on its own is the desktop's shortcut too. It works here where the terminal sends it: most send no Ctrl+Shift.";

function listRow(row: Row, kept: Kept): ListRow {
  if (row.kind === 'head') return { title: row.title, tone: 'accent' };
  if (row.kind === 'prefix') return { title: row.title, detail: keyLabel(kept.prefixKey), indent: 2 };
  return { title: row.title, detail: keysText(row, kept), indent: 2 };
}

/** The key being recorded: the command's, and which of its two. */
interface Recording {
  readonly row: CommandRow;
  readonly alone: boolean;
}

function useActions(kept: Kept) {
  const { link, dialogs } = useShell();
  const deps: KeysDeps = { link, dialogs, preferences: useContext(PreferencesContext) };
  const { outerKey } = useHost();
  const [recording, record] = useState<Recording | null>(null);
  const recordAlone = (row: CommandRow): void => {
    if (row.desktop) record({ row, alone: true });
    else dialogs.notice('Only the key after the prefix: the desktop has no such command');
  };
  const pressed = ({ row, alone }: Recording, key: string): void => {
    record(null);
    if (alone && row.desktop) void setAlone(deps, { id: row.desktop, changes: kept.desktop }, key);
    else void setAfterPrefix(deps, row, key);
  };
  return {
    recording,
    pressed,
    cancel: () => record(null),
    after: (row: CommandRow) => record({ row, alone: false }),
    alone: recordAlone,
    remove: (row: CommandRow) => void removeKeys(deps, row, kept.desktop),
    reset: (row: CommandRow) => void resetKeys(deps, row, kept.desktop),
    resetAll: () => void resetAll(deps),
    prefix: () => void askPrefix(dialogs, deps.preferences, outerKey),
  };
}

type Actions = ReturnType<typeof useActions>;

async function menu(dialogs: Dialogs, row: CommandRow, actions: Actions): Promise<void> {
  const items = [{ id: 'after', title: 'Change the key after the prefix', run: actions.after }, ...(row.desktop ? [{ id: 'alone', title: 'Change the key on its own', run: actions.alone }] : []), { id: 'remove', title: 'Remove', run: actions.remove }, { id: 'reset', title: 'Reset', run: actions.reset }];
  const picked = await dialogs.pick({ title: row.title, choices: items.map(({ id, title }) => ({ id, title })) });
  items.find(({ id }) => id === picked)?.run(row);
}

function keysOf(actions: Actions, row: Row): KeyBinding[] {
  const all: KeyBinding = { key: 'shift+r', label: 'reset all', run: actions.resetAll };
  if (row.kind !== 'command') return [all];
  return [{ key: 'c', label: 'change', run: () => actions.after(row) }, { key: 'o', label: 'on its own', run: () => actions.alone(row) }, { key: 'x', label: 'remove', run: () => actions.remove(row) }, { key: 'r', label: 'reset', run: () => actions.reset(row) }, all];
}

const recordingText = ({ row, alone }: Recording, prefixKey: string): string => (alone ? `Press the keys for "${row.title}" (Ctrl or Alt with a key, or an F key). Esc cancels.` : `Press the key for "${row.title}", pressed after ${keyLabel(prefixKey)}. Esc cancels.`);

export function ShortcutsView({ focused }: ViewProps): ReactNode {
  const { dialogs } = useShell();
  const [prefixKey] = usePreference(PREFIX);
  const [after] = usePreference(SHORTCUTS);
  const kept: Kept = { prefixKey, after, desktop: useDesktopShortcuts() };
  const actions = useActions(kept);
  const [selected, setSelected] = useState<Row>(PREFIX_ROW);
  const { recording } = actions;
  const open = (row: Row): void => {
    if (row.kind === 'prefix') actions.prefix();
    if (row.kind === 'command') void menu(dialogs, row, actions);
  };
  useKeys(focused && !recording, keysOf(actions, selected));
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {/* With the keyboard elsewhere, no key of it is recorded. */}
      {recording && focused ? <Recorder text={recordingText(recording, prefixKey)} onKey={(key) => actions.pressed(recording, key)} onCancel={actions.cancel} /> : <Message text={NOTE} />}
      <List items={ROWS} keyOf={(row) => row.key} row={(row) => listRow(row, kept)} focused={focused && !recording} skips={(row) => row.kind === 'head'} onSelect={setSelected} onOpen={open} onMenu={open} filterable />
    </box>
  );
}
