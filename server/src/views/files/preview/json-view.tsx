// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A .json or .jsonc file as a tree that folds, as the desktop's reader: exact numbers, repeated keys marked, and for a
// file that is broken, where, with Enter to go there in the source.
import * as jsonc from 'jsonc-parser';
import { useMemo, useState, type ReactNode } from 'react';
import { PAGE_SIZE, readJson, type JsonReaderNode } from '@axiboard/shared/json-reader';
import { useKeys } from '../../../ui/hooks';
import { List, type ListRow } from '../../../ui/list';
import { plainText } from '../../../ui/plain-text';
import { Message } from '../../../ui/state';
import type { Tone } from '../../../ui/tone';
import { createKept } from '../kept';
import { firstOpen, jsonRows, type JsonRow, type JsonShown } from './json-rows';

interface JsonPreviewProps {
  readonly source: string;
  readonly path: string;
  readonly focused: boolean;
  /** To the line where the file breaks, in its source. */
  readonly jump: (line: number, column: number) => void;
}

const useKeptShown = createKept<JsonShown | null>();

function toneOf(row: JsonRow): Tone | undefined {
  if (row.duplicate) return 'warning';
  return row.more === null ? undefined : 'accent';
}

function markOf({ open }: JsonRow): string {
  if (open === null) return ' ';
  return open ? '▾' : '▸';
}

const listRow = (row: JsonRow): ListRow => ({ title: plainText(row.title), detail: row.detail, mark: markOf(row), tone: toneOf(row), indent: row.depth * 2 });

/** The same with one node opened or closed. */
function folded(shown: JsonShown, key: string, open: boolean): JsonShown {
  const next = new Set(shown.open);
  if (open) next.add(key);
  else next.delete(key);
  return { ...shown, open: next };
}

const paged = (shown: JsonShown, key: string): JsonShown => ({ ...shown, pages: new Map(shown.pages).set(key, (shown.pages.get(key) ?? PAGE_SIZE) + PAGE_SIZE) });

function Tree({ root, path, focused }: Readonly<{ root: JsonReaderNode; path: string; focused: boolean }>): ReactNode {
  const [kept, keep] = useKeptShown(path, () => null);
  const shown = kept ?? { open: firstOpen(root), pages: new Map<string, number>() };
  const [selected, setSelected] = useState<string | null>(null);
  const rows = jsonRows(root, shown);
  const at = Math.max(
    0,
    rows.findIndex((row) => row.key === selected),
  );
  const change = (next: JsonShown): void => keep(() => next);
  /** For the row the cursor is on. */
  const onRow = (run: (row: JsonRow) => void) => (): void => rows.slice(at, at + 1).forEach(run);
  const right = onRow((row) => {
    if (row.open === false) change(folded(shown, row.key, true));
  });
  // Left closes an open node; on another row it goes to the one that holds it.
  const left = onRow((row) => {
    if (row.open) change(folded(shown, row.key, false));
    else setSelected(rows.slice(0, at).findLast((above) => above.depth < row.depth)?.key ?? row.key);
  });
  useKeys(focused, [
    { key: 'right', label: 'open', run: right },
    { key: 'left', label: 'close', run: left },
  ]);
  const press = (row: JsonRow): void => {
    if (row.more !== null) change(paged(shown, row.more));
    else if (row.open !== null) change(folded(shown, row.key, !row.open));
  };
  return <List items={rows} keyOf={(row) => row.key} row={listRow} selected={selected} onSelect={(row) => setSelected(row.key)} onOpen={press} focused={focused} filterable />;
}

function Broken({ message, focused, go }: Readonly<{ message: string; focused: boolean; go: () => void }>): ReactNode {
  useKeys(focused, [{ key: 'return', label: 'jump to the line', run: go }]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={message} tone="warning" />
      <Message text="Enter: jump to the line" />
    </box>
  );
}

export function JsonPreview({ source, path, focused, jump }: Readonly<JsonPreviewProps>): ReactNode {
  const parsed = useMemo(() => readJson(jsonc, source, { comments: /\.jsonc$/i.test(path) }), [source, path]);
  if (parsed.ok) return <Tree root={parsed.root} path={path} focused={focused} />;
  const { message, line, column } = parsed;
  return <Broken message={`This file is not valid JSON: ${message} (line ${line}, column ${column}).`} focused={focused} go={() => jump(line, column)} />;
}
