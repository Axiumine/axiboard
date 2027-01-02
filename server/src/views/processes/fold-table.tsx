// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A table of processes or of graphs where Enter on a row of one kind opens it, or closes it.
import type { Dispatch, ReactNode, SetStateAction } from 'react';
import { Table, type Column } from '../../ui/kit';
import { toggled } from './marks';

interface FoldTableProps<T> {
  readonly items: readonly T[];
  readonly columns: readonly Column<T>[];
  readonly focused: boolean;
  /** The kind of the rows that open and close. */
  readonly folds: string;
  readonly onSelect: (key: string) => void;
  readonly setOpen: Dispatch<SetStateAction<ReadonlySet<string>>>;
}

export function FoldTable<T extends { readonly key: string; readonly kind: string }>({ items, columns, focused, folds, onSelect, setOpen }: FoldTableProps<T>): ReactNode {
  return (
    <Table
      items={items}
      keyOf={(line) => line.key}
      columns={columns}
      focused={focused}
      onSelect={(line) => onSelect(line.key)}
      onOpen={(line) => {
        if (line.kind === folds) setOpen((was) => toggled(was, line.key));
      }}
    />
  );
}
