// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A value as it is shown, in a cell, on a card or in a record.
import type { ReactElement } from 'react';
import { shortDate } from '../../../../../shared/src/workboard/data/dates';
import type { DateValue, Option, Property, Value } from '../../../../../shared/src/workboard/data/model';
import { shownText } from '../../../../../shared/src/workboard/data/text';
import { isEmpty, optionOf } from '../../../../../shared/src/workboard/data/values';
import { Ico } from './icons';

export function Tag({ option, id }: Readonly<{ option: Option | undefined; id: string }>): ReactElement {
  return <span className={`wbd-tag wbd-c-${option?.color ?? 'gray'}`}>{option?.name ?? id}</span>;
}

const idsOf = (value: Value): string[] => (Array.isArray(value) ? (value as string[]) : [value as string]);

const Tags = ({ property, value }: Readonly<{ property: Property; value: Value }>): ReactElement => (
  <>
    {idsOf(value).map((id) => (
      <Tag key={id} id={id} option={optionOf(property, id)} />
    ))}
  </>
);

const SHOWN: Readonly<Record<string, (property: Property, value: Value) => ReactElement>> = {
  select: (property, value) => <Tags property={property} value={value} />,
  status: (property, value) => <Tags property={property} value={value} />,
  multi_select: (property, value) => <Tags property={property} value={value} />,
  date: (_property, value) => <span className="wbd-date">{shortDate(value as DateValue, new Date().getFullYear())}</span>,
  number: (property, value) => <span className="wbd-number">{shownText(property, value)}</span>,
};

export function CellValue({ property, value }: Readonly<{ property: Property; value: Value | undefined }>): ReactElement | null {
  if (property.type === 'checkbox') return <span className={`wbd-box${value === true ? ' wbd-on' : ''}`}>{value === true && <Ico name="check" size={11} />}</span>;
  if (value === undefined || isEmpty(value)) return null;
  const draw = SHOWN[property.type];
  return draw ? draw(property, value) : <span className="wbd-text">{shownText(property, value)}</span>;
}
