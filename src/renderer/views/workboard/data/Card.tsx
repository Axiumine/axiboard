// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A record as a card of a board, or a line of a list: its title, a box to tick where the table has one, and the rest.
import type { KeyboardEvent, PointerEvent as ReactPointerEvent, ReactElement } from 'react';
import type { Property, TableRecord } from '../../../../../shared/src/workboard/data/model';
import { CellValue } from './CellValue';
import { make, type Open } from './context';
import { said } from './editing';
import { Ico } from './icons';

interface Props {
  open: Open;
  record: TableRecord;
  /** The properties shown under the title. */
  details: readonly Property[];
  className: string;
  onOpen: (id: string) => void;
  onPointerDown?: (event: ReactPointerEvent<HTMLElement>) => void;
  onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void;
  isDragged?: () => boolean;
}

/** The checkbox that stands before the title: the first the table has, unless the view hides it from the details. */
export const tickOf = (properties: readonly Property[]): Property | undefined => properties.find((property) => property.type === 'checkbox' && property.id === 'done');

export function Card({ open, record, details, className, onOpen, onPointerDown, onKeyDown, isDragged }: Readonly<Props>): ReactElement {
  const { title, state } = open;
  const tick = tickOf(state.def.properties);
  const name = (record.values[title.id] as string | undefined) ?? '';
  const isDone = tick !== undefined && record.values[tick.id] === true;
  const toggle = (property: Property): void => {
    make(open, [{ op: 'set', id: record.id, values: { [property.id]: !isDone }, ver: record.ver }], said(isDone ? 'unticked' : 'ticked', record, title));
  };
  return (
    <article
      className={`${className}${isDone ? ' wbd-done' : ''}`}
      data-wbd-card={record.id}
      tabIndex={0}
      aria-label={name || 'Untitled'}
      onPointerDown={onPointerDown}
      onClick={() => {
        if (isDragged?.() !== true) onOpen(record.id);
      }}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === 'Enter') onOpen(record.id);
        else onKeyDown?.(event);
      }}
    >
      {tick && (
        <button
          type="button"
          role="checkbox"
          aria-checked={isDone}
          aria-label={name}
          className={`wbd-box${isDone ? ' wbd-on' : ''}`}
          disabled={state.readOnly}
          onClick={(event) => {
            event.stopPropagation();
            toggle(tick);
          }}
        >
          {isDone && <Ico name="check" size={11} />}
        </button>
      )}
      <b>{name || 'Untitled'}</b>
      <div className="wbd-details">{details.map((property) => (record.values[property.id] === undefined ? null : <CellValue key={property.id} property={property} value={record.values[property.id]} />))}</div>
    </article>
  );
}
