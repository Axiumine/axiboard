// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An icon given as an SVG string (the legacy icon helpers return markup), drawn
// as one React <svg> with no wrapper: the same DOM as `innerHTML = svg`. The
// element, its attributes and the shapes inside it are React elements (Html
// reads the shapes' markup without a DOM). HtmlElement does the same
// for any markup that is one element (the file icon of the Git tab, an <img>).
import { createElement } from 'react';
import { present } from '../../../common/present';
import { Html } from '../project-files/HtmlNodes';
import type { CSSProperties, ReactElement } from 'react';

/** `<tag attributes>inner</tag>`, or a lone `<tag attributes>` / `<tag attributes/>`. */
const ELEMENT = /^\s*<([a-zA-Z][\w-]*)((?:\s+[^\s=>/]+(?:="[^"]*")?)*)\s*(\/?)>(?:([\s\S]*)<\/\1>)?\s*$/;
const ATTRIBUTE = /([^\s=]+)(?:="([^"]*)")?/g;
const VOID = new Set(['img', 'br', 'hr', 'input', 'meta', 'link', 'source', 'wbr', 'area', 'base', 'col', 'embed', 'track']);

/** SVG attribute names are camelCase in React; data- and aria- ones stay as they are. */
function propName(name: string): string {
  if (name === 'class') return 'className';
  if (/^(data|aria)-/.test(name)) return name;
  return name.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
}

const ENTITIES: Record<string, string> = { '&amp;': '&', '&quot;': '"', '&lt;': '<', '&gt;': '>', '&#39;': "'" };
const decode = (value: string): string => value.replace(/&(?:amp|quot|lt|gt|#39);/g, (entity) => present(ENTITIES[entity], 'entity'));

interface Parsed {
  tag: string;
  props: Record<string, string | boolean>;
  inner: string | null;
}

const cache = new Map<string, Parsed | null>();

function parse(html: string): Parsed | null {
  const found = cache.get(html);
  if (found !== undefined) return found;
  const match = ELEMENT.exec(html);
  let parsed: Parsed | null = null;
  if (match) {
    const tag = present(match[1], 'tag of the element');
    const props: Record<string, string | boolean> = {};
    for (const [, name, value] of present(match[2], 'attributes').matchAll(ATTRIBUTE)) props[propName(present(name, 'attribute name'))] = value === undefined ? true : decode(value);
    const selfClosed = match[3] === '/';
    const inner = match[4];
    if (inner !== undefined) {
      // One element only: the tags of this name inside it must open and close in pairs.
      const opens = inner.match(new RegExp(`<${tag}[\\s>/]`, 'g'))?.length ?? 0;
      const closes = inner.match(new RegExp(`</${tag}>`, 'g'))?.length ?? 0;
      if (opens === closes) parsed = { tag, props, inner };
    } else if (selfClosed || VOID.has(tag.toLowerCase())) parsed = { tag, props, inner: null };
  }
  cache.set(html, parsed);
  return parsed;
}

/** Whether `html` is empty or one element this module can draw as React elements (else it has no exact React form). */
export function isPlainElement(html: string): boolean {
  return !html || parse(html) !== null;
}

const CONTENTS: CSSProperties = { display: 'contents' };

/** Markup that is one element, as that element in React; nothing for an empty string (more than one element sits in a wrapper that adds no box). */
export function HtmlElement({ html }: { html: string }): ReactElement | null {
  if (!html) return null;
  const parsed = parse(html);
  if (!parsed) return <span style={CONTENTS} dangerouslySetInnerHTML={{ __html: html }} />;
  if (parsed.inner === null) return createElement(parsed.tag, parsed.props);
  // The shapes inside as elements too (Html reads the markup without a DOM), so the markup is the DOM's own.
  return createElement(parsed.tag, parsed.props, <Html html={parsed.inner} />);
}

/** The SVG `html` as a React <svg>; nothing for an empty string. */
export function SvgIcon({ html }: { html: string }) {
  return <HtmlElement html={html} />;
}
