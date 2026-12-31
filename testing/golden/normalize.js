// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// normalize.js — a stable text form of a DOM tree, so the legacy view and its
// React rewrite can be compared as strings.
'use strict';

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);

/** @typedef {import('./types').NormalizeOptions} NormalizeOptions */
/**
 * What a form control or a <template> has besides an element's members.
 * @typedef {Element & { style?: CSSStyleDeclaration, type?: string, checked?: boolean, value?: string, content?: DocumentFragment }} AnyElement
 */

/** @returns {node is AnyElement} */
const isElement = (/** @type {Node} */ node) => node.nodeType === 1;
/** @returns {node is Text} */
const isText = (/** @type {Node} */ node) => node.nodeType === 3;
/** @returns {node is Document} */
const isDocument = (/** @type {Node} */ node) => node.nodeType === 9;

/** Sorted `prop: value` declarations; empty when there are none. */
function normalizeStyle(/** @type {string} */ style) {
  return String(style)
    .split(';')
    .map((d) => d.trim())
    .filter(Boolean)
    .map((d) => {
      const at = d.indexOf(':');
      if (at < 0) return d.toLowerCase();
      return `${d.slice(0, at).trim().toLowerCase()}: ${d
        .slice(at + 1)
        .trim()
        .replace(/\s+/g, ' ')}`;
    })
    .sort()
    .join('; ');
}

function escapeText(/** @type {string} */ s) {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\u00a0/g, '&nbsp;');
}
function escapeAttr(/** @type {string} */ s) {
  return s
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/\u00a0/g, '&nbsp;');
}

/** An attribute's value as it is compared: the class tokens and the style declarations sorted. */
function attributeValue(/** @type {AnyElement} */ el, /** @type {Attr} */ { name, value }) {
  if (name === 'class') return [...new Set(value.split(/\s+/).filter(Boolean))].sort().join(' ');
  // Through the CSSOM when it can read it, so a raw `background:#d95926`
  // and React's style object (`background: rgb(217, 89, 38)`) compare equal.
  if (name === 'style') return normalizeStyle((el.style && el.style.cssText) || value);
  return value;
}

/** By name, code unit by code unit (a locale's order would change the goldens). */
function byName(/** @type {[string, string]} */ a, /** @type {[string, string]} */ b) {
  if (a[0] < b[0]) return -1;
  return a[0] > b[0] ? 1 : 0;
}

/** The live state of a form control, as pseudo-attributes; none for another element. @returns {[string, string][]} */
function formStateOf(/** @type {AnyElement} */ el) {
  const tag = el.localName;
  if (tag !== 'select' && tag !== 'textarea' && tag !== 'input') return [];
  const type = tag === 'input' ? String(el.type).toLowerCase() : '';
  if (type === 'checkbox' || type === 'radio') return [['@checked', String(!!el.checked)]];
  return type === 'file' ? [] : [['@value', String(el.value)]];
}

function attributesOf(/** @type {AnyElement} */ el, /** @type {NormalizeOptions} */ opts) {
  const ignore = new Set(opts.ignoreAttrs || []);
  if (opts.ignoreReactOwned !== false) ignore.add('data-react-owned');
  /** @type {[string, string][]} */
  const out = [];
  for (const attr of Array.from(el.attributes)) {
    const name = attr.name;
    if (ignore.has(name)) continue;
    const value = attributeValue(el, attr);
    if ((name === 'class' || name === 'style') && !value) continue;
    out.push([name, value]);
  }
  out.sort(byName);
  if (opts.formState !== false) out.push(...formStateOf(el));
  return out.map(([n, v]) => `${n}="${escapeAttr(v)}"`);
}

function textOf(/** @type {string} */ raw, /** @type {NormalizeOptions['whitespace']} */ mode) {
  if (mode === 'preserve') return raw;
  const collapsed = raw.replace(/[ \t\n\r\f]+/g, ' ');
  return mode === 'trim' ? collapsed.trim() : collapsed;
}

/** Children with comments dropped, skipped elements dropped and adjacent text merged. */
function childrenOf(/** @type {Node} */ node, /** @type {NormalizeOptions} */ opts) {
  /** @type {({ text: string, el?: undefined } | { el: AnyElement, text?: undefined })[]} */
  const out = [];
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === 8) continue;
    if (isElement(child) && opts.skip && child.matches(opts.skip)) continue;
    if (isText(child)) {
      const last = out[out.length - 1];
      if (last && last.text !== undefined) {
        last.text += child.data;
        continue;
      }
      out.push({ text: child.data });
      continue;
    }
    if (isElement(child)) out.push({ el: child });
  }
  return out;
}

function serialize(/** @type {Node} */ node, /** @type {NormalizeOptions} */ opts, /** @type {number} */ depth, /** @type {string[]} */ lines) {
  const pad = ' '.repeat(depth * (opts.indent ?? 2));
  for (const item of childrenOf(node, opts)) {
    if (item.text !== undefined) {
      const text = textOf(item.text, opts.whitespace || 'trim');
      if (opts.whitespace !== 'preserve' && !text.trim()) continue;
      lines.push(pad + escapeText(text));
      continue;
    }
    lines.push(...element(item.el, opts, depth));
  }
}

/** @returns {string[]} */
function element(/** @type {AnyElement} */ el, /** @type {NormalizeOptions} */ opts, /** @type {number} */ depth) {
  const pad = ' '.repeat(depth * (opts.indent ?? 2));
  const tag = el.localName;
  const attrs = attributesOf(el, opts);
  const open = `<${tag}${attrs.length ? ' ' + attrs.join(' ') : ''}>`;
  if (VOID.has(tag)) return [pad + open];
  /** @type {string[]} */
  const inner = [];
  // <template> keeps its children in .content.
  serialize(tag === 'template' && el.content ? el.content : el, opts, depth + 1, inner);
  if (!inner.length) return [`${pad}${open}</${tag}>`];
  if (inner.length === 1 && !inner[0].trim().startsWith('<')) return [`${pad}${open}${inner[0].trim()}</${tag}>`];
  return [pad + open, ...inner, `${pad}</${tag}>`];
}

/** @type {(Window & typeof globalThis) | null} */
let parserWindow = null;
function parse(/** @type {string} */ html) {
  if (!parserWindow) {
    const { JSDOM } = require('jsdom');
    parserWindow = new JSDOM('<!doctype html><html><body></body></html>').window;
  }
  const template = parserWindow.document.createElement('template');
  // eslint-disable-next-line no-unsanitized/property -- markup of a test or of a golden, in an inert <template> of a jsdom window that runs no script
  template.innerHTML = html;
  return template.content;
}

/**
 * A stable serialization of a node (or an HTML string, parsed with jsdom):
 * one element or text per line, indented; attributes sorted by name; class
 * tokens sorted; style declarations sorted; comments dropped; whitespace per
 * `whitespace`. Elements are serialized with their own tag (outer), a
 * Document, a DocumentFragment or `{inner: true}` by their children only.
 * @param {Node|string|null|undefined} nodeOrHtml
 * @param {NormalizeOptions} [opts]
 * @returns {string}
 */
function normalizeHtml(nodeOrHtml, opts = {}) {
  if (nodeOrHtml == null) return '';
  const node = typeof nodeOrHtml === 'string' ? parse(nodeOrHtml) : nodeOrHtml;
  /** @type {string[]} */
  const lines = [];
  if (isElement(node) && !opts.inner) lines.push(...element(node, opts, 0));
  else serialize(isDocument(node) ? (node.documentElement.parentNode ?? node) : node, opts, 0, lines);
  return opts.indent === 0 ? lines.map((l) => l.trim()).join('') : lines.join('\n');
}

module.exports = { normalizeHtml, normalizeStyle };
