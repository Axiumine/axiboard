// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An icon given as an SVG string (ICONS / PICONS in icons.ts, the views' own
// dictionaries, harnessIcon…), drawn as React elements with no wrapper: the
// same DOM as `el.innerHTML = svg`, so the legacy CSS (.ctx-icon svg, …) holds.
//
//   <Icon svg={ICONS.terminal(14)} />   <Icon name="gear" size={12} />
import { createElement } from 'react';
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

function toReact(node: ChildNode, key: number): ReactNode {
  if (node.nodeType === 3) return (node as Text).data;
  if (node.nodeType !== 1) return null;
  const el = node as Element;
  const props: Record<string, string> = { key: String(key) };
  for (const name of el.getAttributeNames()) {
    /* v8 ignore next -- an attribute listed by getAttributeNames always has a value, so `?? ''` is never taken */
    props[propName(name)] = el.getAttribute(name) ?? '';
  }
  return createElement(el.localName, props, ...Array.from(el.childNodes).map(toReact));
}

/** The markup as React elements (parsed once per string). */
export function svgElements(html: string): ReactNode[] {
  const found = cache.get(html);
  if (found) return found;
  const template = document.createElement('template');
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
    const make = ICONS[props.name] as (size?: number, cls?: string) => string;
    html = props.size === undefined && props.className === undefined ? make() : make(props.size, props.className);
  }
  return html ? <>{svgElements(html)}</> : null;
}
