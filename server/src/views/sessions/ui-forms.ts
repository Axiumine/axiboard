// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The forms of a shown interface: each field a line to act on, or a line for each of its choices, and the buttons.
import { isList } from '@axiboard/shared/is-record';
import type { ElementNode } from '@openuidev/lang-core';
import { fieldsOf } from '../../../../src/common/unknown-values';
import { add, list, nodes, str, valueOf, type Drawer, type Drawing, type Field, type FieldKind, type Option } from './ui-types';

const KINDS: Readonly<Record<string, FieldKind>> = { Input: 'text', TextArea: 'area', Select: 'select', DatePicker: 'date', Slider: 'slider', RadioGroup: 'one', OptionCards: 'one', Chips: 'many', CheckBoxGroup: 'many', SwitchGroup: 'many' };

const RECORDS: ReadonlySet<string> = new Set(['CheckBoxGroup', 'SwitchGroup']);

/** A password is not shown, and chips or cards say themselves whether several can be chosen. */
function kindOf({ typeName, props }: ElementNode): FieldKind {
  if (typeName === 'Input' && props['type'] === 'password') return 'secret';
  if (typeName === 'Chips' && props['type'] === 'single') return 'one';
  if (typeName === 'OptionCards' && props['type'] === 'multiple') return 'many';
  return KINDS[typeName] ?? 'text';
}

const optionOf = ({ props }: ElementNode): Option => ({
  value: str(props['value']) || str(props['name']),
  label: str(props['label']) || str(props['title']) || str(props['name']),
  detail: str(props['description']) || str(props['subtitle']),
  off: props['disabled'] === true,
  checked: props['defaultChecked'] === true,
});

/** What the field holds before anybody touches it: its value, else its default, as the desktop puts it in the form. */
function initialOf({ props }: ElementNode, kind: FieldKind, { record, options }: Pick<Field, 'record' | 'options'>): unknown {
  const given = props['value'] ?? undefined;
  if (given !== undefined) return given;
  if (record) return Object.fromEntries(options.map((option) => [option.value, option.checked]));
  const start = props['defaultValue'] ?? undefined;
  return kind === 'many' && typeof start === 'string' ? [start] : start;
}

interface Named {
  readonly label: string;
  readonly form: string;
}

function fieldOf(node: ElementNode, { label, form }: Named): Field {
  const { typeName, props } = node;
  const kind = kindOf(node);
  const options = nodes(props['items']).map(optionOf);
  const record = RECORDS.has(typeName);
  const name = str(props['name']);
  return { form, name, label: label || name, component: typeName, kind, options, record, rules: props['rules'], binding: str(props['binding']), placeholder: str(props['placeholder']), initial: initialOf(node, kind, { record, options }) };
}

/** Whether a choice is among what the field holds. */
export function isChosen(value: unknown, field: Field, option: Option): boolean {
  if (field.record) return fieldsOf(value)[option.value] === true;
  return field.kind === 'many' ? list(value).includes(option.value) : value === option.value;
}

const BLANK = '—';

/** How a field's value reads. */
export function shownValue(value: unknown, field: Field): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const text = isList(value) ? value.map(str).join(', ') : str(value);
  if (field.kind === 'secret') return '•'.repeat(text.length) || BLANK;
  const chosen = field.options.find((option) => option.value === text);
  return (chosen?.label ?? text) || field.placeholder || BLANK;
}

function optionMark(field: Field, chosen: boolean): string {
  if (field.kind === 'many') return chosen ? '[x]' : '[ ]';
  return chosen ? '(●)' : '( )';
}

function drawChoices(field: Field, draw: Drawing): void {
  add(draw, field.label);
  const value = valueOf(draw.state, field);
  for (const option of field.options) {
    const about = option.detail ? ` — ${option.detail}` : '';
    const text = `  ${optionMark(field, isChosen(value, field, option))} ${option.label}${about}`;
    add(draw, text, option.off ? { tone: 'muted' } : { control: { kind: 'option', field, option } });
  }
}

function drawField(node: ElementNode, draw: Drawing, label: string): void {
  const field = fieldOf(node, { label, form: draw.form });
  draw.fields.push(field);
  if (field.kind === 'one' || field.kind === 'many') drawChoices(field, draw);
  else add(draw, `${field.label}: ${shownValue(valueOf(draw.state, field), field)}`, { control: { kind: 'field', field } });
}

const formControl: Drawer = (node, draw) => {
  const label = str(node.props['label']);
  for (const input of nodes([node.props['input']])) drawField(input, draw, label);
  const hint = str(node.props['hint']);
  if (hint) add(draw, `  ${hint}`, { tone: 'muted' });
};

const form: Drawer = (node, draw) => {
  const inside = { ...draw, form: str(node.props['name']) };
  draw.walk(node.props['fields'], inside);
  draw.walk(node.props['buttons'], inside);
};

function button(draw: Drawing, label: string, { props }: ElementNode): void {
  const variant = str(props['variant']);
  const control = { kind: 'button' as const, label, action: props['action'], form: draw.form, primary: !variant || variant === 'primary' };
  add(draw, `[ ${label} ]`, { control, tone: props['type'] === 'destructive' ? 'danger' : 'accent' });
}

export const FORM_DRAWERS: ReadonlyMap<string, Drawer> = new Map<string, Drawer>([
  ['Form', form],
  ['FormControl', formControl],
  ...Object.keys(KINDS).map((name): [string, Drawer] => [name, (node, draw) => drawField(node, draw, '')]),
  ['Button', (node, draw) => button(draw, str(node.props['label']), node)],
  ['IconButton', (node, draw) => button(draw, str(node.props['name']), node)],
]);
