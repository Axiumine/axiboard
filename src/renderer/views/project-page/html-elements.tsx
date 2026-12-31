// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A piece of markup that another module still returns as a string (markHtml, stateDot,
// projectStatusChip, scheduleButtonHtml, repoWebLinkHtml of the project helpers and flows), drawn
// as React elements with no wrapper: the same DOM as `el.innerHTML = html`, so the page's CSS and
// the scripts that look the elements up (updateProjectHeaderStatus, bindRepoWebLinks) find what
// they always found. Like ui/Icon's svgElements, for markup that carries `style`, `hidden`...
import { createElement } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { INLINE_COLORED } from '../../theme/paint';
import { Painted } from '../../theme/react';

/** Attributes whose mere presence means true (React wants a boolean for them). */
const BOOLEAN_ATTRIBUTES = new Set(['hidden', 'disabled', 'checked', 'selected', 'readonly', 'required', 'autofocus', 'multiple', 'open']);

const RENAMED: Record<string, string> = { class: 'className', for: 'htmlFor', tabindex: 'tabIndex', readonly: 'readOnly', autofocus: 'autoFocus', maxlength: 'maxLength', colspan: 'colSpan' };

/** The React name of an attribute: data- and aria- ones stay, hyphenated SVG ones are camel-cased. */
function propName(name: string): string {
  if (RENAMED[name]) return RENAMED[name];
  if (/^(data|aria)-/.test(name)) return name;
  return name.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
}

/** `a-b: c; d: e` as the style object React wants (custom properties keep their name). */
export function styleObject(css: string): Record<string, string> {
  const style: Record<string, string> = {};
  for (const declaration of css.split(';')) {
    const colon = declaration.indexOf(':');
    if (colon < 1) continue;
    const name = declaration.slice(0, colon).trim();
    const value = declaration.slice(colon + 1).trim();
    if (!name) continue;
    style[name.startsWith('--') ? name : name.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase())] = value;
  }
  return style;
}

// By its nodeType: a template's nodes belong to a document of its own, whose Element is not the window's.
const isElement = (node: ChildNode): node is Element => node.nodeType === 1;

/** A node of the markup: its text, its element, or nothing (a comment). */
function toReact(node: ChildNode, key: number, extra: Record<string, unknown> = {}): ReactNode {
  let drawn: ReactNode = null;
  if (node.nodeType === 3) drawn = node.nodeValue;
  else if (isElement(node)) drawn = toElement(node, key, extra);
  return drawn;
}

function toElement(el: Element, key: number, extra: Record<string, unknown>): ReactElement {
  const props: Record<string, unknown> = { key, ...extra };
  for (const { name, value } of Array.from(el.attributes)) {
    if (name === 'style') props.style = styleObject(value);
    else if (BOOLEAN_ATTRIBUTES.has(name)) props[propName(name)] = true;
    else props[propName(name)] = value;
  }
  const children = Array.from(el.childNodes).map((child, index) => toReact(child, index));
  // Colours scripts set (a project's square): in the theme's terms (theme/paint.ts).
  if (el.matches(INLINE_COLORED)) {
    const { key: own, ...rest } = props;
    return createElement(Painted, { key: String(own), tag: el.localName, props: rest, children });
  }
  return createElement(el.localName, props, ...children);
}

/**
 * The markup as React elements (nothing for an empty string). `rootProps` (a click handler...) go to
 * every element at the top of the markup: the piece's own buttons are React's, not wired afterwards.
 */
export function htmlElements(html: string, rootProps: Record<string, unknown> = {}): ReactNode[] {
  if (!html) return [];
  const template = document.createElement('template');
  // eslint-disable-next-line no-unsanitized/property -- the app's own markup (project mark, state dot, status chip, buttons, CLI icons), its text escaped where it is made; a template's content is inert
  template.innerHTML = html;
  return Array.from(template.content.childNodes).map((node, key) => toReact(node, key, rootProps));
}
