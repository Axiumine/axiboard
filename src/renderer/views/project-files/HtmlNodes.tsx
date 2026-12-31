// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Markup the page's icon helpers return (the SVG of PICONS, FICONS and SICONS, the <img> of
// fileIconHtml) as React elements: the same elements and attributes, with no wrapper, so a
// row's DOM is what `innerHTML = svg + ...` made. The string is read into a tree once
// (cached by its text) and each node becomes a createElement: nothing is parsed into the
// live document.
import { createElement, Fragment } from 'react';
import type { CSSProperties, ReactElement } from 'react';
import { read, VOID } from './markup-tree';
import type { ElementNode, Tree } from './markup-tree';

const BOOLEAN = new Set(['hidden', 'disabled', 'checked', 'selected', 'multiple', 'open', 'required', 'readonly', 'autofocus']);

/** The name of a React prop for an HTML or SVG attribute (data- and aria- ones stay as they are). */
function propName(name: string): string {
  if (name === 'class') return 'className';
  if (name === 'for') return 'htmlFor';
  if (name === 'tabindex') return 'tabIndex';
  if (name === 'spellcheck') return 'spellCheck';
  if (name === 'readonly') return 'readOnly';
  if (/^(data|aria)-/.test(name)) return name;
  if (name.includes(':')) return name.replace(/:([a-z])/g, (_, letter: string) => letter.toUpperCase());
  return name.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
}

function styleOf(text: string): CSSProperties {
  const style: CSSProperties & Record<string, string> = {};
  for (const part of text.split(';')) {
    const at = part.indexOf(':');
    if (at < 0) continue;
    const property = part.slice(0, at).trim();
    if (!property) continue;
    style[property.startsWith('--') ? property : property.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())] = part.slice(at + 1).trim();
  }
  return style;
}

function propsOf(node: ElementNode, key: number): Record<string, unknown> {
  const props: Record<string, unknown> = { key };
  for (const [name, value] of node.attrs) {
    if (name === 'style') props.style = styleOf(value);
    else if (BOOLEAN.has(name) && value === '') props[propName(name)] = true;
    else props[propName(name)] = value;
  }
  return props;
}

function build(nodes: Tree[]): ReactElement[] {
  return nodes.map((node, key) => {
    if ('text' in node) return createElement(Fragment, { key }, node.text);
    const props = propsOf(node, key);
    return VOID.has(node.tag.toLowerCase()) ? createElement(node.tag, props) : createElement(node.tag, props, ...build(node.children));
  });
}

const cache = new Map<string, ReactElement[]>();
const CACHE_LIMIT = 2000;

/** `html` as the nodes it makes: markup of an icon, put in the place as its own elements. */
export function Html({ html }: { html: string }): ReactElement | null {
  if (!html) return null;
  let nodes = cache.get(html);
  if (!nodes) {
    nodes = build(read(html));
    if (cache.size >= CACHE_LIMIT) cache.clear();
    cache.set(html, nodes);
  }
  return createElement(Fragment, null, ...nodes);
}
