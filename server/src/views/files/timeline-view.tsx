// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Timeline of a file or folder, and what one of its commits changed in the file.
import { useState, type ReactNode } from 'react';
import type { Timeline } from '@axiboard/shared/remote/dto-git';
import type { ViewProps } from '../../ui/contract';
import { escapeIsHeld, useKeys, useLoaded } from '../../ui/hooks';
import { act, DiffView, List, Message, State, useCopy } from '../../ui/kit';
import { timelineDiff, timelineNote, timelineRows, type TimelineRow } from './timeline-data';

interface Of {
  readonly root: string;
  readonly path: string;
}

function Change({ file, row, focused, back }: Readonly<{ file: Of; row: TimelineRow; focused: boolean; back: () => void }>): ReactNode {
  const diff = useLoaded(row.key, (link) => timelineDiff(link, file, row));
  // A diff that finds holds Escape.
  const leave = (): void => {
    if (!escapeIsHeld()) back();
  };
  useKeys(focused, [{ key: 'escape', label: 'back', run: leave }]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={row.entry ? `${row.entry.shortHash} · ${row.entry.subject}` : row.subject} />
      <State of={diff}>{(text) => (text ? <DiffView diff={text} path={file.path} focused={focused} /> : <Message text="The text of the file did not change." />)}</State>
    </box>
  );
}

function Commits({ data, file, isFolder, focused }: Readonly<{ data: Timeline; file: Of; isFolder: boolean; focused: boolean }>): ReactNode {
  const [open, setOpen] = useState<TimelineRow | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const copy = useCopy();
  const rows = timelineRows(data, isFolder);
  const current = rows.find((row) => row.key === selected) ?? rows[0];
  useKeys(focused && !open, [{ key: 'y', label: 'copy commit id', run: () => current?.entry && copy(current.entry.hash) }]);
  if (open) return <Change file={file} row={open} focused={focused} back={() => setOpen(null)} />;
  return (
    <List
      items={rows}
      keyOf={(row) => row.key}
      row={(row) => ({ title: row.subject, detail: row.meta, mark: row.entry ? '●' : '○', tone: row.entry ? 'accent' : 'warning' })}
      selected={selected}
      onSelect={(row) => setSelected(row.key)}
      {...(isFolder ? {} : { onOpen: setOpen })}
      focused={focused}
      empty={timelineNote(data)}
      filterable
    />
  );
}

function History({ root, path, isFolder, focused }: Readonly<Of & { isFolder: boolean; focused: boolean }>): ReactNode {
  const data = useLoaded(`${root}\n${path}`, (link) => act(link, 'get-file-timeline', root, path));
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={`Timeline · ${path}`} />
      <State of={data}>{(timeline) => <Commits data={timeline} file={{ root, path }} isFolder={isFolder} focused={focused} />}</State>
    </box>
  );
}

export function TimelineView({ target, focused }: ViewProps): ReactNode {
  const root = target.folder;
  const path = target.focusOn?.path;
  if (!root || !path) return <Message text="Choose a file in Files, then press t." />;
  return <History root={root} path={path} isFolder={target.focusOn.dir === '1'} focused={focused} />;
}
