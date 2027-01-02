// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// render.ts — a Markdown document as the card shows it: what the preview of Files draws, made safe, and then gone over while
// it is still inert, so that nothing is loaded from the web before the user asks: remote pictures and videos become a
// "Load" button, and the boxes of the tasks become buttons.
import { sanitizeMarkdownHtml } from '../../../../ui/markdown-html';
import { previewMedia } from '../../../viewer/markdown-images';
import { markdownText } from '../../../viewer/markdown-text';

export interface Shown {
  /** Where a picture named by a path of the document's own is read from. */
  media: (href: string) => string;
  /** The web addresses the user asked to load. */
  loaded: ReadonlySet<string>;
}

/** The attributes by which an element reads something by itself; `href` too, but for links, which wait for a click. */
const SOURCES = ['src', 'srcset', 'poster', 'href', 'xlink:href', 'background'];
/** A web address; `//host` too, which a page read from a file takes for a file of another computer. */
function isRemote(address: string): boolean {
  const start = address.trimStart().slice(0, 8).toLowerCase();
  return ['http://', 'https://', '//'].some((prefix) => start.startsWith(prefix));
}
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
/** A style that reads from elsewhere, or hides that it does behind escapes. */
const isRemoteStyle = (style: string): boolean => {
  const plain = style.toLowerCase().replace(/["'\s]/g, '');
  return ['url(http:', 'url(https:', 'url(//', '@import', '\\'].some((sign) => plain.includes(sign));
};

/** The addresses of a srcset, without their widths. */
const addressesOf = (name: string, value: string): string[] => (name === 'srcset' ? value.split(',').map((one) => one.trim().split(/\s+/)[0] ?? '') : [value]);

const isLink = (element: Element): boolean => element.localName === 'a' || element.localName === 'area';

function sourcesOf(element: Element): [string, string][] {
  return SOURCES.flatMap((name): [string, string][] => {
    const value = name === 'href' && isLink(element) ? null : element.getAttribute(name);
    return value === null ? [] : [[name, value]];
  });
}

const hostOf = (address: string): string => /\/\/([^/?#]+)/.exec(address)?.[1] ?? 'the web';

function placeholder(element: Element, address: string): void {
  const document_ = element.ownerDocument;
  const box = document_.createElement('span');
  box.className = 'wb-remote';
  const words = document_.createElement('span');
  words.textContent = `${element.getAttribute('alt') || 'Remote media'} — from ${hostOf(address)}, not loaded`;
  const button = document_.createElement('button');
  button.type = 'button';
  button.dataset['load'] = address;
  button.textContent = 'Load';
  box.append(words, button);
  // A source is of a player or of a picture: all of it waits.
  const whole = element.closest('video, audio, picture') ?? element;
  whole.replaceWith(box);
}

/** The web address an element would read and was not asked to; its own paths are made to lead from the document. */
function held(element: Element, { media, loaded }: Shown): string | null {
  for (const [name, value] of sourcesOf(element)) {
    const waiting = addressesOf(name, value).find((address) => isRemote(address) && !loaded.has(address));
    if (waiting !== undefined) return waiting;
    if (name !== 'srcset' && !isRemote(value) && !HAS_SCHEME.test(value.trim()) && !value.startsWith('#')) element.setAttribute(name, media(value));
  }
  return null;
}

/** A style, or a drawing's paint, that would read from the web is taken away. */
function dropStyles(element: Element): void {
  for (const { name, value } of [...element.attributes]) {
    const isStyle = name === 'style' || /url\(/i.test(value);
    if (isStyle && isRemoteStyle(value)) element.removeAttribute(name);
  }
}

/** What a document says in `data-` attributes is not the card's: only the card's own buttons carry them. */
function dropData(element: Element): void {
  for (const { name } of [...element.attributes]) if (name.startsWith('data-')) element.removeAttribute(name);
}

function tickButtons(root: ParentNode): void {
  const boxes = [...root.querySelectorAll('li > input[type="checkbox"], li > p > input[type="checkbox"]')];
  for (const [index, box] of boxes.entries()) {
    const button = box.ownerDocument.createElement('button');
    button.type = 'button';
    button.className = 'wb-task';
    button.setAttribute('role', 'checkbox');
    button.setAttribute('aria-checked', String(box.hasAttribute('checked')));
    button.setAttribute('aria-label', box.parentElement?.textContent.trim().slice(0, 80) ?? 'Task');
    button.dataset['tick'] = String(index);
    box.closest('li')?.classList.add('wb-task-item');
    box.replaceWith(button);
  }
}

/** The HTML of a document, safe to put in the page. */
export function renderMarkdown(text: string, shown: Shown): string {
  const template = document.createElement('template');
  // eslint-disable-next-line no-unsanitized/property -- sanitized just here, and a <template> loads and runs nothing
  template.innerHTML = sanitizeMarkdownHtml(markdownText(text, { walkTokens: previewMedia('') }));
  for (const element of template.content.querySelectorAll('*')) {
    // A held player took its sources with it.
    if (!template.content.contains(element)) continue;
    dropData(element);
    dropStyles(element);
    const address = held(element, shown);
    if (address !== null) placeholder(element, address);
  }
  tickButtons(template.content);
  return template.innerHTML;
}
