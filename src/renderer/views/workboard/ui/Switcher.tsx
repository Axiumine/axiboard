// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Switcher.tsx — at the top left: which board is open, the others, and the list of the elements.
import { useState, type MouseEvent, type ReactElement } from 'react';
import { useKit, useUi, type Kit } from '../board/kit';
import type { Shelf } from '../board/shelf/shelf';
import { tell } from '../board/session/select';
import type { MenuEntry } from '../board/session/state';
import { Button } from './Button';
import { Icon } from './icons';
import { openMenu } from './open-menu';

async function manage(kit: Kit, shelf: Shelf, request: Parameters<Shelf['manage']>[0]): Promise<void> {
  const answer = await shelf.manage(request);
  if (answer.error) tell(kit, answer.error);
}

async function showRemoved(kit: Kit, shelf: Shelf, button: Element): Promise<void> {
  const { removed = [], error } = await shelf.manage({ do: 'removed' });
  if (error) tell(kit, error);
  else if (removed.length === 0) tell(kit, 'No board was removed.');
  else {
    openMenu(kit, button, 'Removed boards', [{ heading: 'Restore a board' }, ...removed.map(({ id, name }) => ({ label: name, icon: 'undo', run: () => void manage(kit, shelf, { do: 'restore', boardId: id }) }))]);
  }
}

function remove(kit: Kit, shelf: Shelf): void {
  const { id, name } = shelf.current;
  kit.ui.setState({ ask: { text: `Remove the board “${name}”? It can be restored for 30 days.`, yes: 'Remove board', run: () => void manage(kit, shelf, { do: 'remove', boardId: id }) } });
}

function menu(kit: Kit, shelf: Shelf, button: Element, rename: () => void): void {
  const { id } = shelf.current;
  const boards: MenuEntry[] = shelf.boards.map((board) => ({ label: board.name, checked: board.id === id, run: () => shelf.show(board.id) }));
  openMenu(kit, button, 'Boards', [
    { heading: 'Boards of this project' },
    ...boards,
    '-',
    { label: 'New board', icon: 'plus', run: () => void manage(kit, shelf, { do: 'create', name: `Board ${shelf.boards.length + 1}` }) },
    { label: 'Rename…', icon: 'text', run: rename },
    { label: 'Duplicate', icon: 'copy', run: () => void manage(kit, shelf, { do: 'duplicate', boardId: id }) },
    { label: 'Remove…', icon: 'trash', disabled: shelf.boards.length < 2, run: () => remove(kit, shelf) },
    { label: 'Removed boards…', icon: 'history', run: () => void showRemoved(kit, shelf, button) },
  ]);
}

function Rename({ shelf, done }: Readonly<{ shelf: Shelf; done: () => void }>): ReactElement {
  const kit = useKit();
  const { id, name } = shelf.current;
  return (
    <input
      className="wb-board-name"
      autoFocus
      defaultValue={name}
      aria-label="Name of the board"
      onFocus={(event) => event.target.select()}
      onBlur={(event) => {
        done();
        const next = event.target.value.trim();
        if (next && next !== name) void manage(kit, shelf, { do: 'update', boardId: id, name: next });
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Enter') event.currentTarget.blur();
        if (event.key === 'Escape') done();
      }}
    />
  );
}

export function Switcher({ shelf }: Readonly<{ shelf: Shelf }>): ReactElement {
  const kit = useKit();
  const [isRenaming, setRenaming] = useState(false);
  const isListShown = useUi((state) => state.left);
  return (
    <div className="wb-float wb-switcher">
      {isRenaming ? (
        <Rename shelf={shelf} done={() => setRenaming(false)} />
      ) : (
        <button type="button" className="wb-button wb-board-button" aria-haspopup="menu" title="Boards of this project" onClick={(event: MouseEvent) => menu(kit, shelf, event.currentTarget, () => setRenaming(true))}>
          <b>{shelf.current.name}</b>
          <Icon name="chevron" size={13} />
        </button>
      )}
      <span className="wb-rule" />
      <Button icon="list" label="Elements" isOn={isListShown} onClick={() => kit.ui.setState({ left: !isListShown })} />
    </div>
  );
}
