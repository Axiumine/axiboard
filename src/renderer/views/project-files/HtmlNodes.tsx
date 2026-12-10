// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Markup the page's icon helpers return (the SVG of PICONS, FICONS and SICONS, the <img> of
// fileIconHtml) as React elements: the same elements and attributes, with no wrapper, so a
// row's DOM is what `innerHTML = svg + ...` made. The string is read into a tree once
// (cached by its text) and each node becomes a createElement: nothing is parsed into the
// live document.
import { createElement, Fragment } from 'react';
import type { CSSProperties, ReactElement, ReactNode } from 'react';

interface TextNode { text: string }
interface ElementNode { tag: string; attrs: [string, string][]; children: Tree[] }
type Tree = TextNode | ElementNode;

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const BOOLEAN = new Set(['hidden', 'disabled', 'checked', 'selected', 'multiple', 'open', 'required', 'readonly', 'autofocus']);
const ENTITIES: Record<string, string> = { amp: '&', quot: '"', lt: '<', gt: '>', apos: "'", nbsp: ' ' };

function decode(text: string): string {
  return text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (whole, dec: string | undefined, hex: string | undefined, name: string | undefined) => {
    if (dec) return String.fromCodePoint(Number(dec));
    if (hex) return String.fromCodePoint(parseInt(hex, 16));
    return (name && ENTITIES[name.toLowerCase()]) || whole;
  });
}

const NAME = /[^\s=/>]+/y;

/** Read `html` into a tree of elements and text (tags, quoted or bare attributes, void and self-closing elements, comments). */
function read(html: string): Tree[] {
  const root: ElementNode = { tag: '', attrs: [], children: [] };
  const stack: ElementNode[] = [root];
  let i = 0;
  const top = (): ElementNode => stack[stack.length - 1] as ElementNode;
  while (i < html.length) {
    if (html[i] !== '<') {
      const end = html.indexOf('<', i);
      const stop = end < 0 ? html.length : end;
      top().children.push({ text: decode(html.slice(i, stop)) });
      i = stop;
      continue;
    }
    if (html.startsWith('<!--', i)) {
      const end = html.indexOf('-->', i + 4);
      i = end < 0 ? html.length : end + 3;
      continue;
    }
    if (html[i + 1] === '/') {
      const end = html.indexOf('>', i);
      if (stack.length > 1) stack.pop();
      i = end < 0 ? html.length : end + 1;
      continue;
    }
    NAME.lastIndex = i + 1;
    const named = NAME.exec(html);
    if (!named) { top().children.push({ text: '<' }); i += 1; continue; }
    const element: ElementNode = { tag: named[0], attrs: [], children: [] };
    i = NAME.lastIndex;
    let selfClosing = false;
    for (;;) {
      while (i < html.length && /\s/.test(html[i] as string)) i += 1;
      if (i >= html.length) break;
      if (html[i] === '>') { i += 1; break; }
      if (html[i] === '/' && html[i + 1] === '>') { selfClosing = true; i += 2; break; }
      if (html[i] === '/') { i += 1; continue; }
      NAME.lastIndex = i;
      const attr = NAME.exec(html);
      if (!attr) { i += 1; continue; }
      i = NAME.lastIndex;
      let value = '';
      if (html[i] === '=') {
        i += 1;
        const quote = html[i];
        if (quote === '"' || quote === "'") {
          const end = html.indexOf(quote, i + 1);
          value = html.slice(i + 1, end < 0 ? html.length : end);
          i = end < 0 ? html.length : end + 1;
        } else {
          const start = i;
          while (i < html.length && !/[\s>]/.test(html[i] as string)) i += 1;
          value = html.slice(start, i);
        }
      }
      element.attrs.push([attr[0], decode(value)]);
    }
    top().children.push(element);
    if (!selfClosing && !VOID.has(element.tag.toLowerCase())) stack.push(element);
  }
  return root.children;
}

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
  const style: Record<string, string> = {};
  for (const part of text.split(';')) {
    const at = part.indexOf(':');
    if (at < 0) continue;
    const property = part.slice(0, at).trim();
    if (!property) continue;
    style[property.startsWith('--') ? property : property.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())] = part.slice(at + 1).trim();
  }
  return style as CSSProperties;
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

function build(nodes: Tree[]): ReactNode[] {
  return nodes.map((node, key) => {
    if ('text' in node) return node.text;
    const props = propsOf(node, key);
    return VOID.has(node.tag.toLowerCase()) ? createElement(node.tag, props) : createElement(node.tag, props, ...build(node.children));
  });
}

const cache = new Map<string, ReactNode[]>();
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
