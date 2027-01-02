// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Actions.tsx — at the top right: search, what agents did, export and the menu of the board.
import { type MouseEvent, type ReactElement } from 'react';
import type { Paper } from '../../../../../shared/src/workboard/types';
import { exportBoard, importBoard, type ExportKind } from '../board/commands/exporting';
import { useKit, useUi, type Kit } from '../board/kit';
import type { Shelf } from '../board/shelf/shelf';
import { Button } from './Button';
import { openMenu } from './open-menu';

const FORMATS: readonly (readonly [ExportKind, string, string])[] = [
  ['png', 'PNG image', 'image'],
  ['svg', 'SVG image', 'shape'],
  ['markdown', 'Markdown outline', 'note'],
  ['board', 'Board file (.workboard.json)', 'download'],
];

function exportMenu(kit: Kit, shelf: Shelf, button: Element): void {
  const count = kit.ui.getState().selection.size;
  openMenu(kit, button, 'Export', [{ heading: count > 0 ? `Export the selection (${count})` : 'Export the whole board' }, ...FORMATS.map(([kind, label, icon]) => ({ label, icon, run: () => void exportBoard(kit, kind) })), '-', { label: 'Import a board file…', icon: 'upload', run: () => importBoard(kit, shelf) }]);
}

const PAPERS: readonly (readonly [Paper, string])[] = [
  ['dots', 'Dots'],
  ['grid', 'Grid'],
  ['plain', 'Plain'],
];

function boardMenu(kit: Kit, shelf: Shelf, button: Element): void {
  openMenu(kit, button, 'Board menu', [
    { label: 'Recently deleted', icon: 'trash', run: () => kit.ui.setState({ right: 'deleted' }) },
    '-',
    { heading: 'Paper' },
    ...PAPERS.map(([paper, label]) => ({ label, checked: kit.store.board.paper === paper, run: () => void shelf.manage({ do: 'update', boardId: shelf.current.id, paper }) })),
  ]);
}

export function Actions({ shelf }: Readonly<{ shelf: Shelf }>): ReactElement {
  const kit = useKit();
  const isActivityShown = useUi((state) => state.right === 'activity');
  return (
    <div className="wb-float wb-actions">
      <Button icon="search" label="Search this board" keys="⌘F" onClick={() => kit.ui.setState({ popup: { kind: 'search' } })} />
      <Button icon="history" label="Agent activity" isOn={isActivityShown} onClick={() => kit.ui.setState({ right: isActivityShown ? null : 'activity' })} />
      <Button icon="download" label="Export" onClick={(event: MouseEvent) => exportMenu(kit, shelf, event.currentTarget)} />
      <Button icon="more" label="Board menu" onClick={(event: MouseEvent) => boardMenu(kit, shelf, event.currentTarget)} />
    </div>
  );
}
