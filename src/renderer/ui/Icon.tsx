// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An icon given as an SVG string (ICONS / PICONS in icons.ts, the views' own
// dictionaries, harnessIcon…), drawn as React elements with no wrapper: the
// same DOM as `el.innerHTML = svg`, so the legacy CSS (.ctx-icon svg, …) holds.
//
//   <Icon svg={ICONS.terminal(14)} />   <Icon name="gear" size={12} />
import { createElement, Fragment } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { ICONS } from './icons';
import type { IconName } from './icons';

const cache = new Map<string, ReactNode[]>();

/** SVG attribute names are camelCase in React; data- and aria- ones stay as they are. */
function propName(name: string): string {
  if (name === 'class') return 'className';
  if (/^(data|aria)-/.test(name)) return name;
  return name.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
}

const isText = (node: Node): node is Text => node.nodeType === 3;
const isElement = (node: Node): node is Element => node.nodeType === 1;

function toReact(el: ChildNode, key: number): ReactElement | null {
  if (isText(el)) return createElement(Fragment, { key }, el.data);
  if (!isElement(el)) return null;
  const props: Record<string, string> = { key: String(key) };
  for (const attribute of Array.from(el.attributes)) props[propName(attribute.name)] = attribute.value;
  return createElement(el.localName, props, ...Array.from(el.childNodes).map(toReact));
}

/** The markup as React elements (parsed once per string). */
export function svgElements(html: string): ReactNode[] {
  const found = cache.get(html);
  if (found) return found;
  const template = document.createElement('template');
  // eslint-disable-next-line no-unsanitized/property -- the app's own SVG (its icon tables; the badges it builds, their text escaped), never text from outside; a <template> runs nothing
  template.innerHTML = html;
  const nodes = Array.from(template.content.childNodes).map(toReact);
  cache.set(html, nodes);
  return nodes;
}

export type IconProps = { svg: string } | { name: IconName; size?: number; className?: string };

/** The icon as elements; nothing for an empty string. */
export function Icon(props: IconProps): ReactElement | null {
  let html: string;
  if ('svg' in props) html = props.svg;
  else {
    const make: (size?: number, cls?: string) => string = ICONS[props.name];
    html = props.size === undefined && props.className === undefined ? make() : make(props.size, props.className);
  }
  return html ? <>{svgElements(html)}</> : null;
}
