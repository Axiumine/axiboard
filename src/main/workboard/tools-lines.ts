// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An element as read_workboard says it: a short line in the index, and whole when asked by its id, with what a widget shows.
import { toMarkdown } from '../../../shared/src/workboard/markdown-out';
import { oneLine, plainText } from '../../../shared/src/workboard/rich';
import type { BoardElement, ElementWith, End, Rich } from '../../../shared/src/workboard/types';
import { readWidget } from '../../../shared/src/workboard/widgets/registry';
import { isRecord } from '../../../shared/src/workboard/fields';
import { bare } from './tools-draft';
import type { WidgetPlace } from './widgets/part';
import { WIDGET_PARTS } from './widgets/registry';

const SHOWN = 60;
/** What one element may say of itself, in characters. */
const LONGEST = 20_000;

const endOf = (end: End): string => ('el' in end ? end.el : `(${end.at.join(',')})`);

type Says = { [K in BoardElement['kind']]: (element: ElementWith<K>) => string };
const SAYS: Says = {
  sticky: ({ props }) => plainText(props.text),
  text: ({ props }) => plainText(props.text),
  shape: ({ props }) => (props.text ? plainText(props.text) : ''),
  connector: ({ props }) => [`${endOf(props.from)}->${endOf(props.to)}`, props.label?.text].filter(Boolean).join(' '),
  ink: () => '',
  frame: ({ props }) => props.title,
  group: () => '',
  image: ({ props }) => props.path,
  icon: ({ props }) => props.name,
  widget: ({ props }) => {
    const known = readWidget(props);
    return known ? known.def.summary(known.data) : '';
  },
};

const kindOf = (element: BoardElement): string => (element.kind === 'widget' ? element.props.widget : element.kind);
const colorIn = ({ props }: BoardElement): string | undefined => {
  const { color, fill } = props as { color?: string; fill?: string };
  return color ?? fill;
};

export function lineOf(element: BoardElement): string {
  const says = (SAYS[element.kind] as (one: BoardElement) => string)(element);
  const color = colorIn(element);
  // A connector is where what it joins is.
  const place = element.kind === 'connector' ? '' : `[${element.box.join(',')}]`;
  const parts = [element.id, kindOf(element), place, says && JSON.stringify(oneLine(says, SHOWN)), color && color !== 'ink' && color !== 'none' && color !== 'paper' ? color : '', element.frame && `in:${element.frame}`, element.parent && `group:${element.parent}`, element.lock ? 'locked' : ''];
  return parts.filter(Boolean).join(' ');
}

/** What a widget shows now, as its part reads it: a Markdown document's text, a diagram's source, with their versions. */
function shownBy(element: ElementWith<'widget'>, place: WidgetPlace): unknown {
  const known = readWidget(element.props);
  if (!known) return undefined;
  try {
    const value = WIDGET_PARTS[known.def.id]?.read?.(place, known.data);
    // A diagram is changed through what it is drawn from, and its elements say nothing more.
    if (isRecord(value) && value['diagram'] !== undefined) return { diagram: value['diagram'], version: value['version'] };
    return value;
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'It cannot be read.' };
  }
}

function propsOf(element: BoardElement, place: WidgetPlace): Record<string, unknown> {
  if (element.kind === 'widget') return { widget: element.props.widget, data: element.props.data, content: shownBy(element, place) };
  if (element.kind === 'ink') return { strokes: element.props.strokes.length };
  const { text, ...props } = element.props as { text?: Rich } & Record<string, unknown>;
  return { ...props, ...(text && { text: toMarkdown(text) }) };
}

export function detailOf(element: BoardElement, place: WidgetPlace): string {
  const placed = Object.fromEntries(Object.entries(bare(element)).filter(([name]) => name !== 'props' && name !== 'z'));
  const whole = JSON.stringify({ ...placed, ...propsOf(element, place), by: element.by.session === null ? 'user' : element.by.name });
  return whole.length > LONGEST ? `${whole.slice(0, LONGEST)}... (cut: read the file itself for the rest)` : whole;
}
