// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pinned, opened and agent files, as the Files tab of the phone app shows them.
import type { ReactNode } from 'react';
import type { FilesFilter } from '@axiboard/shared/files-sections';
import type { ViewProps } from '../../ui/contract';
import { messageOf, useKeys, useLoaded, useShell } from '../../ui/hooks';
import { act, List, Message, State, type ListRow } from '../../ui/kit';
import { whoKeys } from '../agents/file-agents';
import { createKept } from './kept';
import { filterLabel, listedRows, nextFilter, readListed, unopenable, type ListedData, type ListedRow } from './listed-data';

function goneText({ unreachable, exists }: Extract<ListedRow, { file: unknown }>['file']): string {
  if (unreachable) return 'Cannot be reached now';
  return exists === false ? 'Gone' : '';
}

export function listedRow(item: ListedRow): ListRow {
  if (!('file' in item)) return { title: item.title, tone: 'accent' };
  const { file } = item;
  const gone = goneText(file);
  return {
    title: file.filename || file.filePath,
    detail: [gone, file.projectName, file.displayPath].filter(Boolean).join(' · '),
    mark: item.pinned ? '★' : ' ',
    tone: gone ? 'muted' : undefined,
    indent: 2,
  };
}

const useKeptFilter = createKept<FilesFilter>();
const useKeptRow = createKept<string | null>();

function Lists({ data, focused, reload }: Readonly<{ data: ListedData; focused: boolean; reload: () => void }>): ReactNode {
  const { link, dialogs, navigation } = useShell();
  const [filter, keepFilter] = useKeptFilter('listed', () => 'all');
  const [selected, keepRow] = useKeptRow('listed', () => null);
  const setFilter = (next: FilesFilter): void => keepFilter(() => next);
  const setSelected = (row: string): void => keepRow(() => row);
  const rows = listedRows(data, filter);
  const at = rows.find((row) => row.key === selected);
  const current = at && 'file' in at ? at : null;
  const change = (run: Promise<unknown>): void => void run.then(reload, (error: unknown) => dialogs.notice(messageOf(error), 'error'));
  useKeys(focused, [
    { key: 'f', label: 'filter', run: () => setFilter(nextFilter(filter)) },
    { key: 'p', label: 'pin', run: () => current && change(act(link, 'set-file-pinned', current.file.filePath, !current.pinned)) },
    { key: 'delete', label: 'remove from list', run: () => current?.opened && change(act(link, 'remove-opened-file', current.file.filePath)) },
    { key: 'shift+r', run: reload },
    whoKeys(navigation, current?.file.filePath ?? ''),
  ]);
  const open = (row: ListedRow): void => {
    if (!('file' in row)) return;
    const why = unopenable(row.file);
    if (why) dialogs.notice(why, 'error');
    else navigation.open('files.listed-editor', { focusOn: { filePath: row.file.filePath } });
  };
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={filterLabel(filter)} />
      <List items={rows} keyOf={(row) => row.key} row={listedRow} selected={selected} onSelect={(row) => setSelected(row.key)} onOpen={open} focused={focused} empty="No files yet." filterable />
    </box>
  );
}

export function ListedView({ focused }: ViewProps): ReactNode {
  const data = useLoaded('files.listed', readListed);
  return <State of={data}>{(lists) => <Lists data={lists} focused={focused} reload={data.reload} />}</State>;
}
