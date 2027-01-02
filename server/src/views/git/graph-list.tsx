// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of the History, scrolled and searched: each with its piece of the graph and its columns, and the jumps to the
// checked-out commit and to the stashes.
import { computeGitGraphLayout } from '@axiboard/shared/git-graph-layout';
import { isMutedMerge, nonAncestors } from '@axiboard/shared/git-graph-rows';
import type { RepoRow } from '@axiboard/shared/git-multi-history';
import { useEffect, useMemo, useRef, type ReactNode, type RefObject } from 'react';
import { useKeys, useShell } from '../../ui/hooks';
import { Rows } from '../../ui/rows';
import { Message } from '../../ui/state';
import { useCursor, type Cursor } from '../../ui/use-cursor';
import { useWidth } from '../../ui/use-width';
import { graphCells, type Cell, type Marker } from './graph-chars';
import { columnsFor, hashLength } from './graph-columns';
import { nextAt } from './graph-jumps';
import { GraphRowText, type RepoTag } from './graph-row';
import type { GraphSettings, RepoLook } from './graph-settings';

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
  readonly id: string;
  readonly rows: readonly RepoRow[];
  readonly settings: GraphSettings;
  /** What a repository's own settings say of its rows. */
  readonly lookOf: (folder: string) => RepoLook;
  readonly ticked: ReadonlySet<string>;
  /** What tells a row's repository apart, with several shown. */
  readonly tagOf: ((folder: string) => RepoTag) | null;
  readonly focused: boolean;
  /** The commit this view was opened for, or that the settings scroll to. */
  readonly first: string | undefined;
  /** Where the list says how its cursor goes to a commit of a repository. */
  readonly mover: RefObject<(folder: string, sha: string) => void>;
  readonly onSelect: (row: RepoRow) => void;
  readonly onOpen: (row: RepoRow) => void;
  /** The cursor reached the last row. */
  readonly onEnd: () => void;
}

/** Which rows are dim: merge commits, and what HEAD does not reach, each where the repository's settings ask. */
function useMuted(rows: readonly RepoRow[], lookOf: GraphListProps['lookOf']): (row: RepoRow) => boolean {
  const others = useMemo(() => nonAncestors(rows), [rows]);
  return (row) => {
    const look = lookOf(row.folder);
    return isMutedMerge(row, look.muteMerge) || (look.muteOthers && others.has(row.hash));
  };
}

const isStash = ({ row }: Drawn): boolean => row.kind === 'stash';

/** h to the checked-out commit, t and shift+t to the next and previous stash. */
function useJumps(focused: boolean, cursor: Cursor<Drawn>): void {
  const { dialogs } = useShell();
  const head = (): void => {
    const at = cursor.shown.findIndex(({ row }) => row.isHead);
    if (at < 0) dialogs.notice('The checked-out commit is not among the rows (shift+m loads more)');
    else cursor.to(at);
  };
  const stash = (dir: 1 | -1): void => {
    const at = nextAt(cursor.shown, cursor.index, dir, isStash);
    if (at >= 0) cursor.to(at);
  };
  useKeys(focused, [
    { key: 'h', label: 'HEAD', run: head },
    { key: 't', label: 'stash', run: () => stash(1) },
    { key: 'shift+t', run: () => stash(-1) },
  ]);
}

export function GraphList(props: GraphListProps): ReactNode {
  const { rows, settings, ticked, tagOf, focused, first, onSelect, onOpen, onEnd } = props;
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
  useJumps(focused, cursor);
  props.mover.current = (folder, sha) => {
    const at = cursor.shown.findIndex(({ row }) => row.folder === folder && row.sha === sha);
    if (at >= 0) cursor.to(at);
  };
  const brought = useRef(false);
  const at = first ? rows.findIndex((row) => row.sha === first) : -1;
  useEffect(() => {
    if (brought.current || at < 0) return;
    brought.current = true;
    cursor.to(at);
  });
  const muted = useMuted(rows, props.lookOf);
  const { ref, width, measure } = useWidth();
  // By repository, not by row: this is drawn at each move of the cursor.
  const folders = useMemo(() => [...new Set(rows.map((row) => row.folder))], [rows]);
  const pictures = folders.some((folder) => props.lookOf(folder).avatars);
  const hash = useMemo(() => hashLength(rows), [rows]);
  const looks = { id: props.id, settings, columns: columnsFor(width, settings, pictures, hash) };
  return (
    <box ref={ref} onSizeChange={measure} flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Rows cursor={cursor} focused={focused} keyOf={({ row }) => row.hash}>
        {({ row, cells }, selected) => <GraphRowText row={row} cells={cursor.filter ? alone(cells) : cells} looks={looks} selected={selected} ticked={ticked.has(row.hash)} muted={muted(row)} avatar={props.lookOf(row.folder).avatars} repo={tagOf ? tagOf(row.folder) : null} />}
      </Rows>
      {cursor.shown.length === 0 ? <Message text={cursor.filter ? 'Nothing matches' : 'No commits'} /> : null}
    </box>
  );
}
