// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One folder's own settings (the desktop's Folder Settings), each with “Use global default”.
import { useState, type ReactNode } from 'react';
import type { ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, Message, State, useTheme, type ListRow } from '../../ui/kit';
import { Details } from './details';
import { editFolderRow, folderRows, readFolder, toggleInherit, type FolderData, type FolderRow } from './folder';
import { SETTINGS_EVENTS } from './store';
import { useNote } from './use-note';

interface FolderListProps {
  readonly path: string;
  readonly data: FolderData;
  readonly focused: boolean;
  readonly reload: () => void;
}

const listRow = (row: FolderRow): ListRow => ({ title: row.title, detail: row.inherits ? `${row.value} (global default)` : row.value });

function FolderList({ path, data, focused, reload }: FolderListProps): ReactNode {
  const { link, dialogs } = useShell();
  const [selected, setSelected] = useState<string | null>(null);
  const { note, report } = useNote();
  const rows = folderRows(data);
  const row = rows.find((one) => one.id === selected);
  const context = { link, dialogs, path, data };
  const toggle = (): void => {
    if (row) report(row.id, toggleInherit(row, context), reload);
  };
  useKeys(focused, [{ key: 'u', label: 'use global default', run: toggle }]);
  return (
    <>
      <List items={rows} keyOf={(one) => one.id} row={listRow} focused={focused} selected={selected} onSelect={(one) => setSelected(one.id)} onOpen={(one) => report(one.id, editFolderRow(one, context), reload)} />
      {row ? <Details where={row.section} help={row.help} extra={`[${row.inherits ? 'x' : ' '}] Use global default`} note={note?.id === row.id ? note.note : undefined} /> : null}
    </>
  );
}

function Folder({ path, focused }: { readonly path: string; readonly focused: boolean }): ReactNode {
  const theme = useTheme();
  const read = useLoaded(`folder-settings:${path}`, (link) => readFolder(link, path), SETTINGS_EVENTS);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} minHeight={1}>
      <text fg={theme.muted} flexShrink={0}>
        {path}
      </text>
      <State of={read}>{(data) => <FolderList path={path} data={data} focused={focused} reload={read.reload} />}</State>
    </box>
  );
}

export function FolderSettingsView({ target, focused }: ViewProps): ReactNode {
  if (!target.folder) return <Message text="This project has no folder" />;
  return <Folder path={target.folder} focused={focused} />;
}
