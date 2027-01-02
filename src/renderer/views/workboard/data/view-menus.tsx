// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menus of the bar over a view: filter, sort, group and the properties it shows.
import { useState } from 'react';
import type { ReactElement } from 'react';
import { needsNoValue, operatorsOf } from '../../../../../shared/src/workboard/data/filters';
import type { Filter, Property, Rule, View } from '../../../../../shared/src/workboard/data/model';
import type { Open } from './context';
import { Ico } from './icons';
import { Menu, MenuItem } from './Menu';
import { hiddenToggled } from './view-ops';

export const OPERATOR_NAMES: Readonly<Record<string, string>> = {
  contains: 'contains',
  not_contains: 'does not contain',
  is: 'is',
  is_not: 'is not',
  starts_with: 'starts with',
  eq: '=',
  ne: '≠',
  gt: '>',
  lt: '<',
  gte: '≥',
  lte: '≤',
  before: 'is before',
  after: 'is after',
  on_or_before: 'is on or before',
  on_or_after: 'is on or after',
  checked: 'is ticked',
  unchecked: 'is not ticked',
  in_group: 'is in',
  empty: 'is empty',
  not_empty: 'is not empty',
};

export type ViewMenu = 'filter' | 'sort' | 'group' | 'properties';

interface Props {
  open: Open;
  anchor: Element;
  onClose: () => void;
}

const GROUPS = [
  ['todo', 'To do'],
  ['doing', 'In progress'],
  ['done', 'Done'],
] as const;

function choicesOf(property: Property, op: string): readonly (readonly [string, string])[] | null {
  if (op === 'in_group') return GROUPS;
  const isChoice = property.type === 'select' || property.type === 'status' || property.type === 'multi_select';
  return isChoice ? (property.options ?? []).map((option) => [option.id, option.name] as const) : null;
}

function ValueInput({ property, rule, onChange }: Readonly<{ property: Property; rule: Rule; onChange: (value: unknown) => void }>): ReactElement | null {
  if (needsNoValue(rule.op)) return null;
  const choices = choicesOf(property, rule.op);
  const value = typeof rule.value === 'string' || typeof rule.value === 'number' ? String(rule.value) : '';
  if (choices) {
    return (
      <select className="wbd-input" aria-label="Value" value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">Choose</option>
        {choices.map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    );
  }
  return <input className="wbd-input" aria-label="Value" type={property.type === 'date' ? 'date' : 'text'} inputMode={property.type === 'number' ? 'decimal' : undefined} value={value} onChange={(event) => onChange(event.target.value)} />;
}

function RuleLine({ properties, rule, onChange, onRemove }: Readonly<{ properties: readonly Property[]; rule: Rule; onChange: (rule: Rule) => void; onRemove: () => void }>): ReactElement {
  const property = properties.find((one) => one.id === rule.property) ?? properties[0];
  const choose = (id: string): void => {
    const next = properties.find((one) => one.id === id);
    onChange({ property: id, op: operatorsOf(next?.type ?? '')[0] ?? 'contains' });
  };
  return (
    <div className="wbd-rule">
      <select className="wbd-input" aria-label="Property" value={rule.property} onChange={(event) => choose(event.target.value)}>
        {properties.map((one) => (
          <option key={one.id} value={one.id}>
            {one.name}
          </option>
        ))}
      </select>
      <select className="wbd-input" aria-label="Condition" value={rule.op} onChange={(event) => onChange({ ...rule, op: event.target.value })}>
        {operatorsOf(property?.type ?? '').map((op) => (
          <option key={op} value={op}>
            {OPERATOR_NAMES[op] ?? op}
          </option>
        ))}
      </select>
      {property && <ValueInput property={property} rule={rule} onChange={(value) => onChange({ ...rule, value })} />}
      <button type="button" className="wbd-tool" aria-label="Remove the filter" onClick={onRemove}>
        <Ico name="x" size={12} />
      </button>
    </div>
  );
}

function FilterList({ open }: Readonly<{ open: Open }>): ReactElement {
  const { properties } = open.state.def;
  // Held here while it is written, and given to the view as it goes.
  const [filter, setFilter] = useState<Filter>(open.view.filter ?? { match: 'all', rules: [] });
  const change = (next: Filter): void => {
    setFilter(next);
    open.setView({ filter: next });
  };
  const add = (): void => {
    const [first] = properties;
    if (first) change({ ...filter, rules: [...filter.rules, { property: first.id, op: operatorsOf(first.type)[0] ?? 'contains' }] });
  };
  return (
    <>
      {filter.rules.length > 1 && (
        <select className="wbd-input" aria-label="Match" value={filter.match} onChange={(event) => change({ ...filter, match: event.target.value === 'any' ? 'any' : 'all' })}>
          <option value="all">All of these</option>
          <option value="any">Any of these</option>
        </select>
      )}
      {filter.rules.map((rule, index) => (
        <RuleLine key={index} properties={properties} rule={rule} onChange={(next) => change({ ...filter, rules: filter.rules.map((one, at) => (at === index ? next : one)) })} onRemove={() => change({ ...filter, rules: filter.rules.filter((_, at) => at !== index) })} />
      ))}
      <MenuItem icon="+" onClick={add}>
        Add a filter
      </MenuItem>
    </>
  );
}

type Body = (props: Readonly<{ open: Open; choose: (change: Partial<View>) => void }>) => ReactElement;

const SortList: Body = ({ open, choose }) => {
  const [sort] = open.view.sorts ?? [];
  return (
    <>
      {open.state.def.properties.map((property) => {
        const isOn = sort?.property === property.id;
        const dir = isOn && sort.dir === 'asc' ? 'desc' : 'asc';
        return (
          <MenuItem key={property.id} isOn={isOn} onClick={() => choose({ sorts: [{ property: property.id, dir }] })}>
            <Ico name={property.type} /> {property.name} {isOn && <span className="wbd-faint">{sort.dir === 'asc' ? '↑' : '↓'}</span>}
          </MenuItem>
        );
      })}
      {sort && <MenuItem onClick={() => choose({ sorts: [] })}>Remove the sorting</MenuItem>}
    </>
  );
};

const GroupList: Body = ({ open, choose }) => (
  <>
    {open.state.def.properties
      .filter((property) => property.type !== 'title')
      .map((property) => (
        <MenuItem key={property.id} isOn={open.view.group === property.id} onClick={() => choose({ group: property.id })}>
          <Ico name={property.type} /> {property.name}
        </MenuItem>
      ))}
    {open.view.type !== 'board' && <MenuItem onClick={() => choose({ group: '' })}>No grouping</MenuItem>}
  </>
);

const ShownList: Body = ({ open }) => (
  <>
    {open.state.def.properties
      .filter((property) => property.type !== 'title')
      .map((property) => {
        const isShown = !(open.view.hidden ?? []).includes(property.id);
        return (
          <MenuItem key={property.id} isOn={isShown} onClick={() => open.setView(hiddenToggled(open.view, property.id))}>
            <Ico name={property.type} /> {property.name} {isShown && <Ico name="check" size={12} />}
          </MenuItem>
        );
      })}
  </>
);

const TITLES: Readonly<Record<ViewMenu, string>> = { filter: 'Filter', sort: 'Sort', group: 'Group', properties: 'Properties' };

export function ViewMenuPanel({ which, open, anchor, onClose }: Readonly<Props & { which: ViewMenu }>): ReactElement {
  const choose = (change: Partial<View>): void => {
    // A group that is none is left out of the view.
    open.setView('group' in change && change.group === '' ? { ...change, group: undefined as unknown as string } : change);
    onClose();
  };
  const bodies: Readonly<Record<ViewMenu, ReactElement>> = { filter: <FilterList open={open} />, sort: <SortList open={open} choose={choose} />, group: <GroupList open={open} choose={choose} />, properties: <ShownList open={open} choose={choose} /> };
  return (
    <Menu anchor={anchor} label={TITLES[which]} onClose={onClose}>
      {bodies[which]}
    </Menu>
  );
}
