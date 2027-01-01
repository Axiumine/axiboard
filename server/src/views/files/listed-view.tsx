// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pinned, opened and agent files, as the desktop's Files tab lists them: pins of files and of projects and their
// order, several opened at once, and a file of anywhere added by its path.
import { useState, type ReactNode } from 'react';
import type { FilesFilter } from '@axiboard/shared/files-sections';
import type { ViewProps } from '../../ui/contract';
import { useKeys, useLoaded } from '../../ui/hooks';
import { List, Message, State, type ListRow } from '../../ui/kit';
import { usePreference } from '../../ui/preferences';
import { plainText } from '../../ui/plain-text';
import { EDITOR_TABS } from './editor-tabs';
import { createKept } from './kept';
import { filterLabel, listedRows, nextFilter, openFilesOf, readListed, type ListedData, type ListedRow } from './listed-data';
import { listedKeys, openRows, useListedCommands } from './listed-commands';

function goneText({ unreachable, exists }: Extract<ListedRow, { file: unknown }>['file']): string {
  if (unreachable) return 'Cannot be reached now';
  return exists === false ? 'Gone' : '';
}

function fileMark(pinned: boolean, ticked: boolean): string {
  if (ticked) return '✓';
  return pinned ? '★' : ' ';
}

export function listedRow(item: ListedRow, ticked = false): ListRow {
  if (!('file' in item)) return { title: plainText(item.title), tone: 'accent', ...(item.pin?.pinned ? { mark: '★' } : {}) };
  const { file } = item;
  const gone = goneText(file);
  return {
    title: plainText(file.filename || file.filePath),
    detail: plainText([gone, item.note, file.projectName, file.displayPath].filter(Boolean).join(' · ')),
    mark: fileMark(item.pinned, ticked),
    tone: gone ? 'muted' : undefined,
    indent: 2,
  };
}

const useKeptFilter = createKept<FilesFilter>();
const useKeptRow = createKept<string | null>();

function Lists({ data, focused, reload }: Readonly<{ data: ListedData; focused: boolean; reload: () => void }>): ReactNode {
  const [filter, keepFilter] = useKeptFilter('listed', () => 'all');
  const [selected, keepRow] = useKeptRow('listed', () => null);
  const [ticks, setTicks] = useState<ReadonlySet<string>>(new Set());
  const [tabs] = usePreference(EDITOR_TABS);
  const rows = listedRows(data, filter, openFilesOf(tabs));
  const current = rows.find((row) => row.key === selected) ?? rows[0];
  const commands = useListedCommands({
    data,
    rows,
    ticks,
    setTicks,
    reload,
    select: (key) => keepRow(() => key),
    refilter: () => keepFilter((was) => nextFilter(was)),
  });
  useKeys(focused, listedKeys(commands, current));
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={ticks.size ? `${filterLabel(filter)} · ${ticks.size} selected` : filterLabel(filter)} />
      <List items={rows} keyOf={(row) => row.key} row={(row) => listedRow(row, ticks.has(row.key))} selected={selected} onSelect={(row) => keepRow(() => row.key)} onOpen={(row) => openRows(commands, row)} onMenu={(row) => void commands.menu(row)} focused={focused} empty="No files yet." filterable />
    </box>
  );
}

export function ListedView({ focused }: ViewProps): ReactNode {
  const data = useLoaded('files.listed', readListed, ['opened-files-changed', 'projects-changed', 'draft-changed']);
  return <State of={data}>{(lists) => <Lists data={lists} focused={focused} reload={data.reload} />}</State>;
}
