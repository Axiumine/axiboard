// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The bar over a view: the views of the table to switch between, then search, undo and the menus.
import { useState } from 'react';
import type { ReactElement } from 'react';
import { VIEW_TYPES } from '../../../../../shared/src/workboard/data/model';
import { isOwn, make, type Open } from './context';
import { newId } from './editing';
import { Ico } from './icons';
import { Menu, MenuItem } from './Menu';
import { TableMenu, type TableMenuActions } from './TableMenu';
import { ViewMenuPanel, type ViewMenu } from './view-menus';

interface Props {
  open: Open;
  projectId: string;
  search: string;
  onSearch: (text: string) => void;
  onView: (viewId: string) => void;
  actions: TableMenuActions;
}

const NEW_NAMES = { table: 'Table', board: 'Board', list: 'List' } as const;
const TOOLS: readonly (readonly [ViewMenu, string, string])[] = [
  ['filter', 'filter', 'Filter'],
  ['sort', 'sort', 'Sort'],
  ['group', 'group', 'Group'],
  ['properties', 'eye', 'Properties'],
];

function Views({ open, onView }: Readonly<Pick<Props, 'open' | 'onView'>>): ReactElement {
  const [anchor, setAnchor] = useState<Element | null>(null);
  const add = (type: (typeof VIEW_TYPES)[number]): void => {
    const id = `v${newId()}`;
    const group = open.state.def.properties.find((property) => property.type === 'status' || property.type === 'select')?.id;
    make(open, [{ op: 'put_view', view: { id, name: NEW_NAMES[type], type, ...(type === 'board' && group !== undefined && { group }) } }]);
    onView(id);
    setAnchor(null);
  };
  return (
    <div className="wbd-views" role="tablist">
      {open.state.def.views.map((view) => (
        <button key={view.id} type="button" role="tab" aria-selected={view.id === open.view.id} className={view.id === open.view.id ? 'wbd-on' : undefined} onClick={() => onView(view.id)}>
          <Ico name={view.type} size={13} />
          {view.name}
        </button>
      ))}
      {isOwn(open) && (
        <button type="button" aria-label="New view" onClick={(event) => setAnchor(event.currentTarget)}>
          <Ico name="plus" size={13} />
        </button>
      )}
      {anchor && (
        <Menu anchor={anchor} label="New view" onClose={() => setAnchor(null)}>
          {VIEW_TYPES.map((type) => (
            <MenuItem key={type} onClick={() => add(type)}>
              <Ico name={type} /> {NEW_NAMES[type]}
            </MenuItem>
          ))}
        </Menu>
      )}
    </div>
  );
}

function Steps({ open }: Readonly<{ open: Open }>): ReactElement | null {
  const { state, model } = open;
  if (state.readOnly) return null;
  return (
    <>
      <button type="button" className="wbd-tool" aria-label="Undo" disabled={!state.canUndo} onClick={() => void model.undo()}>
        <Ico name="undo" />
      </button>
      <button type="button" className="wbd-tool" aria-label="Redo" disabled={!state.canRedo} onClick={() => void model.redo()}>
        <Ico name="redo" />
      </button>
    </>
  );
}

export function Toolbar({ open, projectId, search, onSearch, onView, actions }: Readonly<Props>): ReactElement {
  const [menu, setMenu] = useState<{ which: ViewMenu | 'table'; anchor: Element } | null>(null);
  const close = (): void => setMenu(null);
  const group = open.state.def.properties.find((property) => property.id === open.view.group)?.name;
  return (
    <div className="wbd-bar">
      <Views open={open} onView={onView} />
      <div className="wbd-tools">
        <label className="wbd-search">
          <Ico name="search" size={13} />
          <input type="search" aria-label="Search records" placeholder="Search" value={search} onChange={(event) => onSearch(event.target.value)} />
        </label>
        <Steps open={open} />
        {TOOLS.map(([which, icon, label]) => (
          <button key={which} type="button" className="wbd-tool" aria-label={label} aria-haspopup="dialog" onClick={(event) => setMenu({ which, anchor: event.currentTarget })}>
            <Ico name={icon} />
            <span>{which === 'group' && group !== undefined ? `Group: ${group}` : label}</span>
          </button>
        ))}
        <button type="button" className="wbd-tool" aria-label="Table menu" aria-haspopup="dialog" onClick={(event) => setMenu({ which: 'table', anchor: event.currentTarget })}>
          <Ico name="more" />
        </button>
      </div>
      {menu && menu.which !== 'table' && <ViewMenuPanel which={menu.which} open={open} anchor={menu.anchor} onClose={close} />}
      {menu?.which === 'table' && <TableMenu {...actions} open={open} projectId={projectId} anchor={menu.anchor} onClose={close} />}
    </div>
  );
}
