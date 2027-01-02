// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// ElementList.tsx — the list of all the elements: choose, rename, lock and hide them. It is also the board for who does not
// see it.
import { useState, useSyncExternalStore, type KeyboardEvent, type MouseEvent, type ReactElement } from 'react';
import type { BoardOp, Patch } from '../../../../../shared/src/workboard/ops';
import type { BoardElement } from '../../../../../shared/src/workboard/types';
import { useKit, useUi, type Kit } from '../board/kit';
import { iconOf, spokenName, titleOf } from '../board/model/names';
import { select, toggle } from '../board/session/select';
import { tree } from './element-tree';
import { Icon } from './icons';
import { Panel } from './Panel';

const patch = (kit: Kit, { id, ver }: BoardElement, set: Patch): void => {
  const op: BoardOp = { op: 'patch', id, set, ver };
  kit.store.commit([op]);
};

function Rename({ element, done }: Readonly<{ element: BoardElement; done: () => void }>): ReactElement {
  const kit = useKit();
  const keep = (value: string): void => {
    done();
    if (value.trim() !== titleOf(element, kit.store.doc.get)) patch(kit, element, { name: value.trim().slice(0, 200) || null });
  };
  return (
    <input
      autoFocus
      defaultValue={element.name ?? titleOf(element, kit.store.doc.get)}
      aria-label="Name"
      onBlur={(event) => keep(event.target.value)}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Enter') event.currentTarget.blur();
        if (event.key === 'Escape') done();
      }}
    />
  );
}

/** Arrows go from row to row. */
function onArrows(event: KeyboardEvent<HTMLElement>): void {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  const rows = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('.wb-row-name')];
  const from = rows.indexOf(event.currentTarget.ownerDocument.activeElement as HTMLButtonElement);
  rows[from + (event.key === 'ArrowDown' ? 1 : -1)]?.focus();
  event.preventDefault();
  event.stopPropagation();
}

function choose(kit: Kit, id: string, event: MouseEvent): void {
  if (event.shiftKey || event.metaKey || event.ctrlKey) toggle(kit, id);
  else select(kit, [id]);
  kit.engine.fit(kit.ui.getState().selection, { margin: 160, most: kit.engine.view.z });
}

function Toggles({ element }: Readonly<{ element: BoardElement }>): ReactElement {
  const kit = useKit();
  const { lock, hidden } = element;
  return (
    <>
      <button type="button" className={`wb-row-toggle${lock ? ' is-on' : ''}`} aria-label={lock ? 'Unlock' : 'Lock'} aria-pressed={lock === true} onClick={() => patch(kit, element, { lock: lock ? null : true })}>
        <Icon name={lock ? 'lock' : 'unlock'} size={12} />
      </button>
      <button type="button" className={`wb-row-toggle${hidden ? ' is-on' : ''}`} aria-label={hidden ? 'Show' : 'Hide'} aria-pressed={hidden === true} onClick={() => patch(kit, element, { hidden: hidden ? null : true })}>
        <Icon name={hidden ? 'hidden' : 'eye'} size={12} />
      </button>
    </>
  );
}

function Line({ element, depth, isLast }: Readonly<{ element: BoardElement; depth: number; isLast: boolean }>): ReactElement {
  const kit = useKit();
  const [isRenaming, setRenaming] = useState(false);
  const isSelected = useUi((state) => state.selection.has(element.id));
  return (
    <div className={`wb-row${isSelected ? ' is-selected' : ''}`} role="treeitem" aria-level={depth + 1} aria-selected={isSelected} style={{ paddingLeft: 4 + depth * 16 }}>
      {isRenaming ? (
        <Rename element={element} done={() => setRenaming(false)} />
      ) : (
        <button
          type="button"
          className="wb-row-name"
          tabIndex={isLast || isSelected ? 0 : -1}
          aria-label={spokenName(element, kit.store.doc.get)}
          onClick={(event) => choose(kit, element.id, event)}
          onDoubleClick={() => setRenaming(true)}
          onKeyDown={(event) => {
            if (event.key === 'F2') setRenaming(true);
          }}
        >
          <Icon name={iconOf(element)} size={13} />
          <span>{titleOf(element, kit.store.doc.get)}</span>
          {element.by.session === null ? null : (
            <i title={`Added by ${element.by.name}`}>
              <Icon name="bot" size={11} />
            </i>
          )}
        </button>
      )}
      <Toggles element={element} />
    </div>
  );
}

export function ElementList(): ReactElement {
  const kit = useKit();
  useSyncExternalStore(kit.engine.subscribe, kit.engine.mounted);
  const branches = tree(kit.store.doc.all());
  return (
    <Panel title="Elements" side="left" onClose={() => kit.ui.setState({ left: false })}>
      <div role="tree" aria-label="Elements" aria-multiselectable="true" onKeyDown={onArrows}>
        {branches.map(({ title, rows }, at) => (
          <div key={title ?? 'frames'} role="group">
            {title ? <h4>{title}</h4> : null}
            {rows.map(({ element, depth }, index) => (
              <Line key={element.id} element={element} depth={depth} isLast={at === 0 && index === 0} />
            ))}
          </div>
        ))}
        {branches.length === 0 ? <p className="wb-faint">Nothing on this board yet.</p> : null}
      </div>
    </Panel>
  );
}
