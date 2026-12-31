// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Changes tab draws its icons and the file-type images the way the
// legacy view did: from HTML strings (GICONS here, PICONS in projects-view.js,
// fileIconHtml in file-icons.js). `htmlNodes` turns such a string into React
// elements, with no wrapper element, so the DOM stays what the legacy view made.
import * as React from 'react';
import { present } from '../../../common/present';

const ATTRIBUTES: Record<string, string> = { class: 'className', for: 'htmlFor', viewbox: 'viewBox' };

/** The React prop name of an HTML or SVG attribute. */
function propName(name: string): string {
  if (name in ATTRIBUTES) return present(ATTRIBUTES[name], 'React name of the attribute');
  if (name.startsWith('data-') || name.startsWith('aria-')) return name;
  return name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
}

const isElement = (node: Node): node is Element => node.nodeType === 1;

/** A node of the markup: its text, its element, or nothing (a comment). */
function convert(node: Node, key: number): React.ReactNode {
  let drawn: React.ReactNode = null;
  if (node.nodeType === 3) drawn = node.nodeValue;
  else if (isElement(node)) drawn = toElement(node, key);
  return drawn;
}

function toElement(el: Element, key: number): React.ReactElement {
  const props: Record<string, unknown> = { key };
  for (const attr of Array.from(el.attributes)) props[propName(attr.name)] = attr.value;
  const children = Array.from(el.childNodes).map(convert);
  return React.createElement(el.localName, props, ...(children.length ? children : []));
}

const cache = new Map<string, React.ReactNode>();

function parseNodes(html: string): React.ReactNode {
  const template = document.createElement('template');
  // eslint-disable-next-line no-unsanitized/property -- the app's own markup (the tab's icons, a file icon picked from the theme's table, the Impact button), no text from outside; a template's content is inert
  template.innerHTML = html;
  const nodes = Array.from(template.content.childNodes).map(convert);
  return nodes.length === 1 ? nodes[0] : nodes;
}

/** The elements an HTML string holds (a single one when it holds one), for use among other children. */
export function htmlNodes(html: string): React.ReactNode {
  if (!html) return null;
  let out = cache.get(html);
  if (out === undefined) {
    out = parseNodes(html);
    cache.set(html, out);
  }
  return out;
}

const svg = (s: number, stroke: string, extra: string, body: string): string => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round"${extra}>${body}</svg>`;

/** The Git tab's own icons (project-git-view.js GICONS). */
export const GICONS = {
  plus: (s = 13): string => svg(s, '2.2', '', '<path d="M12 5v14M5 12h14"/>'),
  minus: (s = 13): string => svg(s, '2.2', '', '<path d="M5 12h14"/>'),
  check: (s = 13): string => svg(s, '2.2', ' stroke-linejoin="round"', '<path d="m5 12 5 5 9-10"/>'),
  edit: (s = 13): string => svg(s, '2.2', ' stroke-linejoin="round"', '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>'),
  discard: (s = 13): string => svg(s, '2.2', ' stroke-linejoin="round"', '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'),
};

/** The few icons of projects-view.js PICONS this tab uses. */
export const PICONS = {
  chevronDown: (s = 11): string => svg(s, '2.2', ' stroke-linejoin="round"', '<path d="m6 9 6 6 6-6"/>'),
  chevronRight: (s = 11): string => svg(s, '2.5', ' stroke-linejoin="round"', '<path d="m9 6 6 6-6 6"/>'),
  folder: (s = 12): string => svg(s, '2', ' stroke-linejoin="round"', '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>'),
  branch: (s = 12): string => svg(s, '2', ' stroke-linejoin="round"', '<path d="M6 3v12"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/>'),
  list: (s = 14): string => svg(s, '2', ' stroke-linejoin="round"', '<path d="M4 6h16"/><path d="M4 12h10"/><path d="M4 18h7"/>'),
  tree: (s = 14): string => svg(s, '2', ' stroke-linejoin="round"', '<path d="M21 12h-8"/><path d="M21 6H8"/><path d="M21 18h-8"/><path d="M3 6v4c0 1.1.9 2 2 2h3"/><path d="M3 10v6c0 1.1.9 2 2 2h3"/>'),
  refresh: (s = 14): string => svg(s, '2', ' stroke-linejoin="round"', '<path d="M20 7v5h-5"/><path d="M4 17v-5h5"/><path d="M6.1 7a7 7 0 0 1 11.6-2L20 8M4 16l2.3 3A7 7 0 0 0 17.9 17"/>'),
};
