// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Markup the other scripts hand over as strings (the icons of ui/icons, a project's square from
// markButtonHtml, a state dot from stateDot, a star from starIconSvg) as React elements, so the
// project list renders it inside its live tree: the same elements and attributes, in the same order,
// owned by React (a later render patches them in place, as the old DOM-patching render did).
import { createElement } from 'react';
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import { INLINE_COLORED } from '../../theme/paint';
import { Painted } from '../../theme/react';

const SVG_NS = 'http://www.w3.org/2000/svg';
const BOOLEAN_ATTRIBUTES = new Set(['hidden', 'disabled', 'checked', 'readonly', 'required', 'selected', 'multiple', 'autofocus', 'open']);
const RENAMED: Record<string, string> = { class: 'className', for: 'htmlFor', tabindex: 'tabIndex', readonly: 'readOnly', autofocus: 'autoFocus', colspan: 'colSpan', rowspan: 'rowSpan', maxlength: 'maxLength', contenteditable: 'contentEditable', spellcheck: 'spellCheck' };

/** An inline style attribute as React's style object. */
export function styleObject(text: string): CSSProperties {
  const out: Record<string, string> = {};
  for (const declaration of text.split(';')) {
    const at = declaration.indexOf(':');
    if (at < 0) continue;
    const name = declaration.slice(0, at).trim();
    if (!name) continue;
    out[name.startsWith('--') ? name : name.toLowerCase().replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())] = declaration.slice(at + 1).trim();
  }
  return out;
}

function propName(name: string, svg: boolean): string {
  if (RENAMED[name]) return RENAMED[name];
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored at the start, two fixed words with nothing repeated
  if (/^(data|aria)-/.test(name) || name.includes(':')) return name;
  return svg ? name.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase()) : name;
}

/** The attributes of `el` as React props, in their order. */
export function propsOf(el: Element): Record<string, unknown> {
  const svg = el.namespaceURI === SVG_NS;
  const props: Record<string, unknown> = {};
  for (const { name, value } of Array.from(el.attributes)) {
    if (name === 'style') props.style = styleObject(value);
    else if (!svg && BOOLEAN_ATTRIBUTES.has(name)) props[propName(name, svg)] = true;
    else props[propName(name, svg)] = value;
  }
  return props;
}

// By nodeType and name, not instanceof: a node of another window's document has other classes.
const isText = (node: ChildNode): node is Text => node.nodeType === 3;
const isElement = (node: ChildNode): node is Element => node.nodeType === 1;
const isTemplate = (el: Element): el is HTMLTemplateElement => el.localName === 'template';

/** The element of an element node, keyed by its place; nothing for any other node (a comment). */
function elementNode(node: ChildNode, key: number): ReactElement | null {
  if (!isElement(node)) return null;
  const el = node;
  // Colours scripts set (a project's square, a track's tag): in the theme's terms (theme/paint.ts).
  if (el.matches(INLINE_COLORED)) return createElement(Painted, { key: String(key), tag: el.localName, props: propsOf(el), children: childrenOf(el) });
  return createElement(el.localName, { key: String(key), ...propsOf(el) }, ...childrenOf(el));
}

// A text node is its own text.
const toReact = (node: ChildNode, key: number): ReactNode => (isText(node) ? node.data : elementNode(node, key));

function childrenOf(el: Element): ReactNode[] {
  const source = isTemplate(el) ? el.content : el;
  return Array.from(source.childNodes).map(toReact);
}

const parsed = new Map<string, ChildNode[]>();

function parse(html: string): ChildNode[] {
  let nodes = parsed.get(html);
  if (!nodes) {
    const template = document.createElement('template');
    // eslint-disable-next-line no-unsanitized/property -- an inert <template>: nothing in it runs or loads, and it is drawn again as React elements, which set no on* attribute
    template.innerHTML = html;
    nodes = Array.from(template.content.childNodes);
    if (parsed.size > 500) parsed.clear();
    parsed.set(html, nodes);
  }
  return nodes;
}

/** The markup as React nodes (text and elements, keyed by position). */
export function htmlNodes(html: string | null | undefined): ReactNode[] {
  if (!html) return [];
  return parse(html).map(toReact);
}

/**
 * The one element of `html` as a React element, with `extra` props merged over its attributes
 * (handlers, a ref): a button handed over as markup can take a click.
 */
export function HtmlElement({ html, ...extra }: { html: string } & Record<string, unknown>): ReactElement | null {
  const root = parse(html).find(isElement);
  if (!root) return null;
  if (root.matches(INLINE_COLORED)) return createElement(Painted, { tag: root.localName, props: { ...propsOf(root), ...extra }, children: childrenOf(root) });
  return createElement(root.localName, { ...propsOf(root), ...extra }, ...childrenOf(root));
}
