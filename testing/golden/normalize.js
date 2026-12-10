// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// normalize.js — a stable text form of a DOM tree, so the legacy view and its
// React rewrite can be compared as strings.
'use strict';

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);

/**
 * @typedef {object} NormalizeOptions
 * @property {'trim'|'collapse'|'preserve'} [whitespace='trim']
 *   trim: runs of whitespace become one space, text is trimmed, whitespace-only text is dropped;
 *   collapse: runs become one space, whitespace-only text between elements is dropped;
 *   preserve: text as is.
 * @property {string[]} [ignoreAttrs]  attribute names left out everywhere
 * @property {boolean} [ignoreReactOwned=true]  leave out data-react-owned
 * @property {string} [skip]  a selector: matching elements (and their subtrees) are left out
 * @property {boolean} [formState=true]  adds the live state of form controls as
 *   pseudo-attributes after the real ones: `@value` (input, textarea, select) and
 *   `@checked` (checkbox, radio); the HTML alone does not show what code set
 * @property {boolean} [inner=false]  for an element, its children only
 * @property {number} [indent=2]  spaces per level; 0 puts everything on one line
 */

/** Sorted `prop: value` declarations; empty when there are none. */
function normalizeStyle(style) {
  return String(style)
    .split(';')
    .map(d => d.trim())
    .filter(Boolean)
    .map(d => {
      const at = d.indexOf(':');
      if (at < 0) return d.toLowerCase();
      return `${d.slice(0, at).trim().toLowerCase()}: ${d.slice(at + 1).trim().replace(/\s+/g, ' ')}`;
    })
    .sort()
    .join('; ');
}

function escapeText(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/ /g, '&nbsp;'); }
function escapeAttr(s) { return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/ /g, '&nbsp;'); }

function attributesOf(el, opts) {
  const ignore = new Set(opts.ignoreAttrs || []);
  if (opts.ignoreReactOwned !== false) ignore.add('data-react-owned');
  const out = [];
  for (const attr of Array.from(el.attributes)) {
    const name = attr.name;
    if (ignore.has(name)) continue;
    let value = attr.value;
    if (name === 'class') value = [...new Set(value.split(/\s+/).filter(Boolean))].sort().join(' ');
    // Through the CSSOM when it can read it, so a raw `background:#d95926`
    // and React's style object (`background: rgb(217, 89, 38)`) compare equal.
    else if (name === 'style') value = normalizeStyle((el.style && el.style.cssText) || value);
    if ((name === 'class' || name === 'style') && !value) continue;
    out.push([name, value]);
  }
  out.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  if (opts.formState !== false) {
    const tag = el.localName;
    if (tag === 'select' || tag === 'textarea' || tag === 'input') {
      const type = tag === 'input' ? String(el.type).toLowerCase() : '';
      if (type === 'checkbox' || type === 'radio') out.push(['@checked', String(!!el.checked)]);
      else if (type !== 'file') out.push(['@value', String(el.value)]);
    }
  }
  return out.map(([n, v]) => `${n}="${escapeAttr(v)}"`);
}

function textOf(raw, mode) {
  if (mode === 'preserve') return raw;
  const collapsed = raw.replace(/[ \t\n\r\f]+/g, ' ');
  return mode === 'trim' ? collapsed.trim() : collapsed;
}

/** Children with comments dropped, skipped elements dropped and adjacent text merged. */
function childrenOf(node, opts) {
  const out = [];
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === 8) continue;
    if (child.nodeType === 1 && opts.skip && child.matches(opts.skip)) continue;
    if (child.nodeType === 3) {
      const last = out[out.length - 1];
      if (last && last.text !== undefined) { last.text += child.data; continue; }
      out.push({ text: child.data });
      continue;
    }
    if (child.nodeType === 1) out.push({ el: child });
  }
  return out;
}

function serialize(node, opts, depth, lines) {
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

function element(el, opts, depth) {
  const pad = ' '.repeat(depth * (opts.indent ?? 2));
  const tag = el.localName;
  const attrs = attributesOf(el, opts);
  const open = `<${tag}${attrs.length ? ' ' + attrs.join(' ') : ''}>`;
  if (VOID.has(tag)) return [pad + open];
  const inner = [];
  // <template> keeps its children in .content.
  serialize(tag === 'template' && el.content ? el.content : el, opts, depth + 1, inner);
  if (!inner.length) return [`${pad}${open}</${tag}>`];
  if (inner.length === 1 && !inner[0].trim().startsWith('<')) return [`${pad}${open}${inner[0].trim()}</${tag}>`];
  return [pad + open, ...inner, `${pad}</${tag}>`];
}

let parserWindow = null;
function parse(html) {
  if (!parserWindow) {
    const { JSDOM } = require('jsdom');
    parserWindow = new JSDOM('<!doctype html><html><body></body></html>').window;
  }
  const template = parserWindow.document.createElement('template');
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
  const lines = [];
  if (node.nodeType === 1 && !opts.inner) lines.push(...element(node, opts, 0));
  else serialize(node.nodeType === 9 ? node.documentElement.parentNode : node, opts, 0, lines);
  return (opts.indent === 0 ? lines.map(l => l.trim()).join('') : lines.join('\n'));
}

module.exports = { normalizeHtml, normalizeStyle };
