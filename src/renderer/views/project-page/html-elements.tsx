// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A piece of markup that another module still returns as a string (markHtml, stateDot,
// projectStatusChip, scheduleButtonHtml, repoWebLinkHtml of the project helpers and flows), drawn
// as React elements with no wrapper: the same DOM as `el.innerHTML = html`, so the page's CSS and
// the scripts that look the elements up (updateProjectHeaderStatus, bindRepoWebLinks) find what
// they always found. Like ui/Icon's svgElements, for markup that carries `style`, `hidden`...
import { createElement } from 'react';
import type { ReactNode } from 'react';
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

function toReact(node: ChildNode, key: number, extra: Record<string, unknown> = {}): ReactNode {
  if (node.nodeType === 3) return (node as Text).data;
  if (node.nodeType !== 1) return null;
  const el = node as Element;
  const props: Record<string, unknown> = { key, ...extra };
  for (const name of el.getAttributeNames()) {
    const value = el.getAttribute(name) ?? '';
    if (name === 'style') props.style = styleObject(value);
    else if (BOOLEAN_ATTRIBUTES.has(name)) props[propName(name)] = true;
    else props[propName(name)] = value;
  }
  const children = Array.from(el.childNodes).map((child, index) => toReact(child, index));
  // Colours scripts set (a project's square): in the theme's terms (theme/paint.ts).
  if (el.matches(INLINE_COLORED)) {
    const { key: own, ...rest } = props;
    return createElement(Painted, { key: own as number, tag: el.localName, props: rest, children });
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
  template.innerHTML = html;
  return Array.from(template.content.childNodes).map((node, key) => toReact(node, key, rootProps));
}
