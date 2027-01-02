// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menu of a column: rename it, change its type (saying first what would be lost), move, hide, sort by it, delete.
import { useState } from 'react';
import type { ReactElement } from 'react';
import { lostBy, retyped } from '../../../../../shared/src/workboard/data/convert';
import { PROPERTY_TYPES, type Property, type PropertyType, type Value, type View } from '../../../../../shared/src/workboard/data/model';
import { columnsOf } from '../../../../../shared/src/workboard/data/schema';
import { isOwn, make, type Open } from './context';
import { newId } from './editing';
import { Ico } from './icons';
import { Menu, MenuItem } from './Menu';
import { hiddenToggled, movedColumn } from './view-ops';

export const TYPE_NAMES: Readonly<Record<string, string>> = { title: 'Title', text: 'Text', number: 'Number', checkbox: 'Checkbox', date: 'Date', select: 'Select', multi_select: 'Multi-select', status: 'Status', url: 'URL', file: 'File' };
const TYPES = PROPERTY_TYPES.filter((type) => type !== 'title');

interface Props {
  open: Open;
  property: Property;
  anchor: Element;
  onClose: () => void;
}

const valuesOf = ({ state }: Open, id: string): Value[] => [...state.records.values()].flatMap((record) => record.values[id] ?? []);

function NameInput({ open, property, onClose }: Readonly<Omit<Props, 'anchor'>>): ReactElement {
  const [name, setName] = useState(property.name);
  const write = (): void => {
    const trimmed = name.trim();
    if (trimmed && trimmed !== property.name) make(open, [{ op: 'put_property', property: { ...property, name: trimmed } }]);
  };
  return (
    <input
      className="wbd-input"
      aria-label="Property name"
      value={name}
      onChange={(event) => setName(event.target.value)}
      onBlur={write}
      onKeyDown={(event) => {
        if (event.key !== 'Enter') return;
        write();
        onClose();
      }}
    />
  );
}

function TypeList({ open, property, onClose }: Readonly<Omit<Props, 'anchor'>>): ReactElement {
  const [asked, setAsked] = useState<{ next: Property; lost: number } | null>(null);
  const apply = (next: Property): void => {
    make(open, [{ op: 'put_property', property: next }]);
    onClose();
  };
  const choose = (type: PropertyType): void => {
    const values = valuesOf(open, property.id);
    const next = retyped(property, type, values, newId);
    const lost = lostBy(property, next, values);
    if (lost === 0) apply(next);
    else setAsked({ next, lost });
  };
  if (asked) {
    return (
      <div className="wbd-confirm" role="alert">
        <p>
          {asked.lost} {asked.lost === 1 ? 'value does' : 'values do'} not fit {TYPE_NAMES[asked.next.type]} and will be emptied.
        </p>
        <button type="button" className="wbd-btn wbd-primary" onClick={() => apply(asked.next)}>
          Change the type
        </button>
        <button type="button" className="wbd-btn" onClick={() => setAsked(null)}>
          Cancel
        </button>
      </div>
    );
  }
  return (
    <>
      {TYPES.map((type) => (
        <MenuItem key={type} icon={undefined} isOn={property.type === type} onClick={() => choose(type)}>
          <Ico name={type} /> {TYPE_NAMES[type]}
        </MenuItem>
      ))}
    </>
  );
}

function ViewItems({ open, property, onClose }: Readonly<Omit<Props, 'anchor'>>): ReactElement {
  const { view, state } = open;
  const at = columnsOf(state.def.properties, view).findIndex((one) => one.id === property.id);
  const change = (next: Partial<View>): void => {
    open.setView(next);
    onClose();
  };
  return (
    <>
      <MenuItem onClick={() => change({ sorts: [{ property: property.id, dir: 'asc' }] })}>Sort ascending</MenuItem>
      <MenuItem onClick={() => change({ sorts: [{ property: property.id, dir: 'desc' }] })}>Sort descending</MenuItem>
      {property.type !== 'title' && (
        <>
          <MenuItem onClick={() => change(movedColumn(state.def.properties, view, property.id, at - 1))}>Move left</MenuItem>
          <MenuItem onClick={() => change(movedColumn(state.def.properties, view, property.id, at + 1))}>Move right</MenuItem>
          <MenuItem onClick={() => change(hiddenToggled(view, property.id))}>Hide in this view</MenuItem>
        </>
      )}
    </>
  );
}

export function PropertyMenu(props: Readonly<Props>): ReactElement {
  const { open, property, anchor, onClose } = props;
  const [isTyping, setTyping] = useState(false);
  const own = isOwn(open);
  const drop = (): void => {
    make(open, [{ op: 'delete_property', id: property.id }], `Property “${property.name}” deleted.`);
    onClose();
  };
  return (
    <Menu anchor={anchor} label={property.name} onClose={onClose}>
      {own && <NameInput open={open} property={property} onClose={onClose} />}
      {own && property.type !== 'title' && (
        <MenuItem onClick={() => setTyping(!isTyping)}>
          Type: {TYPE_NAMES[property.type] ?? 'newer than this app'} <Ico name="right" size={12} />
        </MenuItem>
      )}
      {isTyping && <TypeList open={open} property={property} onClose={onClose} />}
      {!isTyping && <ViewItems open={open} property={property} onClose={onClose} />}
      {own && !isTyping && property.type !== 'title' && (
        <MenuItem isDanger onClick={drop}>
          Delete property
        </MenuItem>
      )}
    </Menu>
  );
}

export function NewPropertyMenu({ open, anchor, onClose }: Readonly<Omit<Props, 'property'>>): ReactElement {
  const [name, setName] = useState('');
  const add = (type: PropertyType): void => {
    const taken = new Set(open.state.def.properties.map((property) => property.name.toLowerCase()));
    const base = name.trim() || (TYPE_NAMES[type] ?? 'Property');
    let free = base;
    let next = 2;
    while (taken.has(free.toLowerCase())) free = `${base} ${next++}`;
    make(open, [{ op: 'put_property', property: retyped({ id: newId(), name: free, type }, type, [], newId) }]);
    onClose();
  };
  return (
    <Menu anchor={anchor} label="New property" onClose={onClose}>
      <input className="wbd-input" aria-label="Property name" placeholder="Property name" value={name} onChange={(event) => setName(event.target.value)} />
      {TYPES.map((type) => (
        <MenuItem key={type} onClick={() => add(type)}>
          <Ico name={type} /> {TYPE_NAMES[type]}
        </MenuItem>
      ))}
    </Menu>
  );
}
