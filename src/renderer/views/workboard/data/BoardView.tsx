// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The board: a column for each value of the property it groups by, and the records as cards that are dragged between
// them, or moved with Alt and the arrows.
import type { KeyboardEvent, ReactElement } from 'react';
import { groupRecords } from '../../../../../shared/src/workboard/data/group';
import type { Property, TableRecord } from '../../../../../shared/src/workboard/data/model';
import type { Group } from '../../../../../shared/src/workboard/data/query';
import { columnsOf } from '../../../../../shared/src/workboard/data/schema';
import { Card } from './Card';
import { moveOps, stepDrop, type Drop } from './board-moves';
import { make, type Open } from './context';
import { said } from './editing';
import { Ico } from './icons';
import { useCardDrag } from './use-card-drag';

/** A column shows so many cards, and says how many more there are. */
const MOST_CARDS = 200;

interface Props {
  open: Open;
  records: readonly TableRecord[];
  onOpen: (id: string) => void;
  onNew: (values: Record<string, unknown>) => void;
}

const groupable = (property: Property): boolean => property.type === 'status' || property.type === 'select' || property.type === 'checkbox' || property.type === 'multi_select';

export function boardProperty({ state, view }: Pick<Open, 'state' | 'view'>): Property | undefined {
  const { properties } = state.def;
  return properties.find((property) => property.id === view.group) ?? properties.find(groupable);
}

type Drag = ReturnType<typeof useCardDrag>;

interface CardProps {
  open: Open;
  groups: readonly Group[];
  group: Group;
  record: TableRecord;
  details: readonly Property[];
  drag: Drag;
  onOpen: (id: string) => void;
  drop: (id: string, to: Drop) => void;
}

function BoardCard({ open, groups, group, record, details, drag, onOpen, drop }: Readonly<CardProps>): ReactElement {
  const { dragging, start, moved } = drag;
  const isBefore = dragging?.over?.before === record.id && dragging.over.column === group.key;
  const onKey = (event: KeyboardEvent): void => {
    const to = event.altKey ? stepDrop(groups, group.key, record.id, event.key) : null;
    if (!to) return;
    event.preventDefault();
    drop(record.id, to);
  };
  return <Card open={open} record={record} details={details} className={`wbd-card${dragging?.id === record.id ? ' wbd-away' : ''}${isBefore ? ' wbd-here' : ''}`} onOpen={onOpen} isDragged={() => moved.current} {...(!open.state.readOnly && { onPointerDown: (event) => start(event, record.id), onKeyDown: onKey })} />;
}

function useDrop(open: Open, records: readonly TableRecord[], property: Property | undefined, groups: readonly Group[]) {
  return (id: string, to: Drop): void => {
    const record = records.find((one) => one.id === id);
    if (!record || !property) return;
    const isOrdered = (open.view.sorts ?? []).length === 0;
    const column = groups.find((group) => group.key === to.column);
    const what = column?.records.includes(record) === true ? 'reordered' : `moved to “${column?.name ?? ''}”`;
    make(open, moveOps({ groups, property, isOrdered }, record, to), said(what, record, open.title));
  };
}

export function BoardView({ open, records, onOpen, onNew }: Readonly<Props>): ReactElement {
  const property = boardProperty(open);
  const groups = property ? groupRecords(property, records) : [];
  const drop = useDrop(open, records, property, groups);
  const drag = useCardDrag(drop);
  if (!property) return <p className="wbd-note">A board groups the records by a status, a select or a checkbox: this table has none yet.</p>;
  const details = columnsOf(open.state.def.properties, open.view).filter((one) => one.type !== 'title' && one.id !== property.id);
  return (
    <div className="wbd-board">
      {groups.map((group) => (
        <section key={group.key} className={`wbd-column${drag.dragging?.over?.column === group.key ? ' wbd-over' : ''}`} data-wbd-col={group.key} aria-label={group.name}>
          <header>
            <b className="wbd-cut">{group.name}</b>
            <em>{group.records.length}</em>
          </header>
          {group.records.slice(0, MOST_CARDS).map((record) => (
            <BoardCard key={record.id} open={open} groups={groups} group={group} record={record} details={details} drag={drag} onOpen={onOpen} drop={drop} />
          ))}
          {group.records.length > MOST_CARDS && <p className="wbd-note">{group.records.length - MOST_CARDS} more: narrow them with a filter.</p>}
          {!open.state.readOnly && (
            <button type="button" className="wbd-new" onClick={() => onNew(group.value === null ? {} : { [property.id]: group.value })}>
              <Ico name="plus" size={13} /> New
            </button>
          )}
        </section>
      ))}
    </div>
  );
}
