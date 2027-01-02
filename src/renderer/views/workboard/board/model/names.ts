// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// names.ts — what an element is called: in the list of elements, to a screen reader and over the keys.
import { oneLine, plainText } from '../../../../../../shared/src/workboard/rich';
import type { BoardElement, ElementKind, ElementOf, Rich } from '../../../../../../shared/src/workboard/types';
import { readWidget } from '../../../../../../shared/src/workboard/widgets/registry';

export const KIND_NAMES: Readonly<Record<ElementKind, string>> = { sticky: 'Sticky note', text: 'Text', shape: 'Shape', connector: 'Connector', ink: 'Drawing', frame: 'Frame', group: 'Group', image: 'Image', icon: 'Icon', widget: 'Widget' };
const ICONS: Readonly<Record<ElementKind, string>> = { sticky: 'sticky', text: 'text', shape: 'shape', connector: 'connector', ink: 'widget', frame: 'frame', group: 'group', image: 'image', icon: 'widget', widget: 'widget' };

type Get = (id: string) => BoardElement | undefined;

const words = (rich: Rich | undefined): string => (rich ? plainText(rich).replace(/\n+/g, ' · ') : '');

function endName(end: ElementOf<'connector'>['props']['from'], get: Get): string {
  const element = 'el' in end ? get(end.el) : undefined;
  return element && element.kind !== 'connector' ? titleOf(element, get) : '•';
}

function ownWords(element: BoardElement, get: Get): string {
  switch (element.kind) {
    case 'sticky':
    case 'text':
    case 'shape':
      return words(element.props.text);
    case 'frame':
      return element.props.title;
    case 'connector':
      return `${endName(element.props.from, get)} → ${endName(element.props.to, get)}`;
    case 'image':
      return element.alt ?? element.props.path.split('/').at(-1) ?? '';
    default:
      return element.kind === 'widget' ? widgetWords(element) : '';
  }
}

function widgetWords({ props }: ElementOf<'widget'>): string {
  const known = readWidget(props);
  return known ? known.def.summary(known.data) : props.widget;
}

/** Its name in one short line. */
export function titleOf(element: BoardElement, get: Get): string {
  return oneLine(element.name ?? ownWords(element, get), 60) || KIND_NAMES[element.kind];
}

export function iconOf(element: BoardElement): string {
  if (element.kind === 'widget') return readWidget(element.props)?.def.icon ?? 'widget';
  return ICONS[element.kind];
}

/** What a screen reader says of it. */
export function spokenName(element: BoardElement, get: Get): string {
  const color = element.kind === 'sticky' ? element.props.color : '';
  const title = titleOf(element, get);
  const kind = KIND_NAMES[element.kind];
  return [kind, title === kind ? '' : title, color, element.lock ? 'locked' : ''].filter(Boolean).join(', ');
}
