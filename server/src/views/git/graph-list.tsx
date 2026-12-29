// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of the History, scrolled and searched: each with its piece of the graph.
import { computeGitGraphLayout } from '@axiboard/shared/git-graph-layout';
import type { RepoRow } from '@axiboard/shared/git-multi-history';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { Rows } from '../../ui/rows';
import { Message } from '../../ui/state';
import { useCursor } from '../../ui/use-cursor';
import { graphCells, type Cell, type Marker } from './graph-chars';
import { GraphRowText } from './graph-row';

export interface Drawn {
  readonly row: RepoRow;
  readonly cells: Cell[];
}

/** Each row with its piece of the graph: the layout has one for each row, in the rows' order. */
export function drawnRows(rows: readonly RepoRow[]): Drawn[] {
  const layout = computeGitGraphLayout([...rows], 'date');
  const markers = new Map<string, Marker>(rows.filter((row) => row.kind !== 'commit').map((row) => [row.hash, row.kind]));
  return graphCells(layout, markers).flatMap((cells, at) => rows.slice(at, at + 1).map((row) => ({ row, cells })));
}

const searched = (row: RepoRow): string => `${row.subject} ${row.authorName} ${row.sha} ${(row.refs?.heads ?? []).join(' ')} ${(row.refs?.tags ?? []).join(' ')}`;

/** A search leaves gaps in the lines: each row shows its mark alone. */
const alone = (cells: readonly Cell[]): Cell[] => cells.filter((cell) => cell.char === '●' || cell.char === '○' || cell.char === '◆');

export interface GraphListProps {
  readonly rows: readonly RepoRow[];
  readonly palette: readonly string[];
  readonly ticked: ReadonlySet<string>;
  readonly label: ((folder: string) => string) | null;
  readonly focused: boolean;
  /** The commit this view was opened for. */
  readonly first: string | undefined;
  readonly onSelect: (row: RepoRow) => void;
  readonly onOpen: (row: RepoRow) => void;
  /** The cursor reached the last row. */
  readonly onEnd: () => void;
}

export function GraphList({ rows, palette, ticked, label, focused, first, onSelect, onOpen, onEnd }: GraphListProps): ReactNode {
  const drawn = useMemo(() => drawnRows(rows), [rows]);
  const cursor = useCursor<Drawn>({
    items: drawn,
    keyOf: ({ row }) => row.hash,
    textOf: ({ row }) => searched(row),
    focused,
    filterable: true,
    onSelect: ({ row }) => {
      onSelect(row);
      if (row.hash === rows.at(-1)?.hash) onEnd();
    },
    onOpen: ({ row }) => onOpen(row),
  });
  const brought = useRef(false);
  const at = first ? rows.findIndex((row) => row.sha === first) : -1;
  useEffect(() => {
    if (brought.current || at < 0) return;
    brought.current = true;
    cursor.to(at);
  });
  return (
    <>
      <Rows cursor={cursor} focused={focused} keyOf={({ row }) => row.hash}>
        {({ row, cells }, selected) => <GraphRowText row={row} cells={cursor.filter ? alone(cells) : cells} palette={palette} selected={selected} ticked={ticked.has(row.hash)} repo={label ? label(row.folder) : null} />}
      </Rows>
      {cursor.shown.length === 0 ? <Message text={cursor.filter ? 'Nothing matches' : 'No commits'} /> : null}
    </>
  );
}
