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

// `<tag attributes>inner</tag>`, or a lone `<tag attributes>` / `<tag attributes/>`, read one piece at a time: each
// sticky expression starts where the one before ended, so none holds a repetition inside another.
/** `<tag` after any blanks. */
const OPENING = /^\s*<([a-zA-Z][\w-]*)/;
/** An attribute's name, after the blanks before it. */
const NAME = /\s+([^\s=>/]+)/y;
/** Its value, where it has one. */
const VALUE = /="([^"]*)"/y;
/** The end of the opening tag. */
const OPENING_END = /\s*(\/?)>/y;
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

/** The opening tag at the start of the markup, and what follows it. */
interface Opening {
  tag: string;
  props: Record<string, string | boolean>;
  selfClosed: boolean;
  rest: string;
}

const cache = new Map<string, Parsed | null>();

function readAt(pattern: RegExp, text: string, at: number): RegExpExecArray | null {
  pattern.lastIndex = at;
  return pattern.exec(text);
}

function readOpening(html: string): Opening | null {
  const start = OPENING.exec(html);
  if (!start) return null;
  const tag = present(start[1], 'tag of the element');
  const props: Record<string, string | boolean> = {};
  let at = start[0].length;
  let name = readAt(NAME, html, at);
  while (name) {
    at = NAME.lastIndex;
    const value = readAt(VALUE, html, at);
    if (value) at = VALUE.lastIndex;
    props[propName(present(name[1], 'attribute name'))] = value ? decode(present(value[1], 'attribute value')) : true;
    name = readAt(NAME, html, at);
  }
  const end = readAt(OPENING_END, html, at);
  return end ? { tag, props, selfClosed: end[1] === '/', rest: html.slice(OPENING_END.lastIndex) } : null;
}

/** One element only: the tags of this name inside it must open and close in pairs. */
function inPairs(inner: string, tag: string): boolean {
  const opens = inner
    .split(`<${tag}`)
    .slice(1)
    // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- one character tested at the start, with nothing repeated
    .filter((after) => /^[\s>/]/.test(after)).length;
  return opens === inner.split(`</${tag}>`).length - 1;
}

/** The element the opening tag starts, when what follows it ends it, or is nothing and it needs no end. */
function elementOf({ tag, props, selfClosed, rest }: Opening): Parsed | null {
  const written = rest.trimEnd();
  const close = `</${tag}>`;
  if (written.endsWith(close)) {
    const inner = written.slice(0, -close.length);
    return inPairs(inner, tag) ? { tag, props, inner } : null;
  }
  const alone = !written && (selfClosed || VOID.has(tag.toLowerCase()));
  return alone ? { tag, props, inner: null } : null;
}

function parse(html: string): Parsed | null {
  const found = cache.get(html);
  if (found !== undefined) return found;
  const opening = readOpening(html);
  const parsed = opening ? elementOf(opening) : null;
  cache.set(html, parsed);
  return parsed;
}

/** Whether `html` is empty or one element this module can draw as React elements (else it has no exact React form). */
export function isPlainElement(html: string): boolean {
  return !html || parse(html) !== null;
}

const CONTENTS: CSSProperties = { display: 'contents' };

/** Markup that is one element, as that element in React; nothing for an empty string (more than one element sits in a wrapper that adds no box). */
export function HtmlElement({ html }: Readonly<{ html: string }>): ReactElement | null {
  if (!html) return null;
  const parsed = parse(html);
  // nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- the markup is an icon of the app's own, more than one element of it
  if (!parsed) return <span style={CONTENTS} dangerouslySetInnerHTML={{ __html: html }} />;
  if (parsed.inner === null) return createElement(parsed.tag, parsed.props);
  // The shapes inside as elements too (Html reads the markup without a DOM), so the markup is the DOM's own.
  return createElement(parsed.tag, parsed.props, <Html html={parsed.inner} />);
}

/** The SVG `html` as a React <svg>; nothing for an empty string. */
export function SvgIcon({ html }: Readonly<{ html: string }>) {
  return <HtmlElement html={html} />;
}
