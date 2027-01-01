// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An interface an agent showed, as the terminal draws it: lines, some of them a control the cursor can act on. What a
// component is given is the agent's, so every value is read for what it is.
import { isList } from '@axiboard/shared/is-record';
import { isElementNode, type ElementNode } from '@openuidev/lang-core';
import type { Tone } from '../../ui/tone';

export interface Option {
  readonly value: string;
  readonly label: string;
  readonly detail: string;
  readonly off: boolean;
  /** A box or a switch that starts ticked. */
  readonly checked: boolean;
}

export type FieldKind = 'text' | 'area' | 'secret' | 'date' | 'slider' | 'select' | 'one' | 'many';

export interface Field {
  readonly form: string;
  readonly name: string;
  readonly label: string;
  /** The component's name, sent with the value as the desktop sends it. */
  readonly component: string;
  readonly kind: FieldKind;
  readonly options: readonly Option[];
  readonly rules: unknown;
  readonly initial: unknown;
  /** The $variable its value is, when it is one. */
  readonly binding: string;
  /** Several choices kept as a record of yes and no, not as a list. */
  readonly record: boolean;
  readonly placeholder: string;
}

export interface Button {
  readonly kind: 'button';
  readonly label: string;
  readonly action: unknown;
  readonly form: string;
  readonly primary: boolean;
}

export type Control = Button | { readonly kind: 'field'; readonly field: Field } | { readonly kind: 'option'; readonly field: Field; readonly option: Option } | { readonly kind: 'pick'; readonly group: string; readonly value: string } | { readonly kind: 'close'; readonly variable: string };

export interface UiLine {
  readonly key: string;
  readonly text: string;
  readonly indent: number;
  readonly tone?: Tone | undefined;
  readonly markdown?: boolean;
  readonly control?: Control;
  /** A picture that the source holds, as a data address. */
  readonly picture?: string;
}

export interface UiState {
  /** The $variables. */
  readonly vars: Readonly<Record<string, unknown>>;
  /** What was chosen or written, by form and name. */
  readonly values: Readonly<Record<string, unknown>>;
  /** The tab chosen of each group, and the sections opened. */
  readonly picked: Readonly<Record<string, string>>;
}

export interface Drawing {
  readonly state: UiState;
  readonly lines: UiLine[];
  readonly fields: Field[];
  /** Draws what is inside: a component, a list of them, a text. */
  readonly walk: (value: unknown, draw: Drawing) => void;
  readonly form: string;
  readonly indent: number;
}

export type Drawer = (node: ElementNode, draw: Drawing) => void;

export function add(draw: Drawing, text: string, more: Omit<UiLine, 'key' | 'text' | 'indent'> = {}): void {
  draw.lines.push({ key: String(draw.lines.length), text, indent: draw.indent, ...more });
}

export const deeper = (draw: Drawing): Drawing => ({ ...draw, indent: draw.indent + 1 });

export function str(value: unknown): string {
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return typeof value === 'string' ? value : '';
}

export const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

export const nodes = (value: unknown): ElementNode[] => list(value).filter(isElementNode);

const NAMING = ['text', 'label', 'value', 'title', 'heading'];

/** What a value says in one line, as a cell of a table: a tag or a button by its words. */
export function textOf(value: unknown): string {
  if (isElementNode(value)) return NAMING.map((name) => str(value.props[name])).find(Boolean) ?? '';
  if (isList(value)) return value.map(textOf).filter(Boolean).join(', ');
  return str(value);
}

export const valueKey = ({ form, name }: Pick<Field, 'form' | 'name'>): string => `${form}\n${name}`;

export function valueOf(state: UiState, field: Field): unknown {
  const key = valueKey(field);
  return key in state.values ? state.values[key] : field.initial;
}
