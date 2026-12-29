// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The parts of a disk, or the folders of a project: Enter opens and closes what has more in it.
import type { ReactNode } from 'react';
import { Table, type Column } from '../../ui/kit';
import type { DiskLine } from './disk-lines';

export interface DiskTableProps {
  readonly lines: readonly DiskLine[];
  readonly focused: boolean;
  readonly onToggle: (id: string) => void;
}

function nameText({ depth, toggle, open, name }: DiskLine): string {
  const chevron = open ? '▾ ' : '▸ ';
  return `${'  '.repeat(depth)}${toggle ? chevron : '  '}${name}`;
}

const COLUMNS: readonly Column<DiskLine>[] = [
  { title: 'Name', text: nameText },
  { title: 'Size', width: 10, align: 'right', text: (line) => line.value },
  { title: 'Share', width: 7, align: 'right', text: (line) => line.share },
  { title: 'Note', width: 22, text: (line) => line.note, tone: () => 'muted' },
];

export function DiskTable({ lines, focused, onToggle }: DiskTableProps): ReactNode {
  return (
    <Table
      items={lines}
      keyOf={(line) => line.key}
      columns={COLUMNS}
      focused={focused}
      openOnClick
      onOpen={(line) => {
        if (line.toggle) onToggle(line.toggle);
      }}
    />
  );
}
