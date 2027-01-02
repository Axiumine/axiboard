// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The filters and the sorting of the view, as labels that are taken away.
import type { ReactElement } from 'react';
import { needsNoValue } from '../../../../../shared/src/workboard/data/filters';
import type { Property, Rule } from '../../../../../shared/src/workboard/data/model';
import type { Open } from './context';
import { Ico } from './icons';
import { OPERATOR_NAMES } from './view-menus';

function wordsOf(properties: readonly Property[], { property, op, value }: Rule): string {
  const found = properties.find((one) => one.id === property);
  const option = found?.options?.find((one) => one.id === value)?.name;
  const shown = option ?? (typeof value === 'string' || typeof value === 'number' ? String(value) : '');
  return [found?.name ?? '?', OPERATOR_NAMES[op] ?? op, shown].filter(Boolean).join(' ');
}

const Chip = ({ text, onRemove }: Readonly<{ text: string; onRemove: () => void }>): ReactElement => (
  <span className="wbd-chip">
    {text}
    <button type="button" aria-label={`Remove ${text}`} onClick={onRemove}>
      <Ico name="x" size={11} />
    </button>
  </span>
);

export function Chips({ open }: Readonly<{ open: Open }>): ReactElement | null {
  const { view, state } = open;
  const rules = view.filter?.rules ?? [];
  // One that is still being written says nothing yet.
  const isWritten = ({ op, value }: Rule): boolean => needsNoValue(op) || (value !== undefined && value !== '');
  const sorts = view.sorts ?? [];
  if (!rules.some(isWritten) && sorts.length === 0) return null;
  const { properties } = state.def;
  return (
    <div className="wbd-chips">
      {rules.map((rule, index) => (isWritten(rule) ? <Chip key={index} text={wordsOf(properties, rule)} onRemove={() => open.setView({ filter: { match: view.filter?.match ?? 'all', rules: rules.filter((_, at) => at !== index) } })} /> : null))}
      {sorts.map((sort) => (
        <Chip key={sort.property} text={`${sort.dir === 'asc' ? '↑' : '↓'} ${properties.find((one) => one.id === sort.property)?.name ?? '?'}`} onRemove={() => open.setView({ sorts: sorts.filter((one) => one !== sort) })} />
      ))}
    </div>
  );
}
