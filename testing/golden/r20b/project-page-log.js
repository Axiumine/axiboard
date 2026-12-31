// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// How the log of project-page.js (and of r21/sessions-page.js) writes what its stand-ins were given: an argument, a
// node, and a row of a menu.

/** @typedef {{ nodeType?: number, localName?: string, nodeName?: string, id?: unknown, className?: unknown, sessionId?: unknown }} Looked */

/** A node: its tag with its id and classes, or its node name. @param {Looked} o */
function nodeText(o) {
  if (o.nodeType !== 1) return `#${o.nodeName}`;
  const id = o.id ? '#' + o.id : '';
  const classes = o.className && typeof o.className === 'string' ? '.' + o.className.trim().split(/\s+/).join('.') : '';
  return `<${o.localName}${id}${classes}>`;
}

/** A session, a project or a track by its name alone; null for anything else. @param {Looked} o */
function namedText(o) {
  if (typeof o.sessionId === 'string' && 'projectPath' in o) return `session:${o.sessionId}`;
  if ('root' in o && 'tracks' in o) return `project:${o.id}`;
  if (typeof o.id === 'string' && 'sessions' in o && !('root' in o)) return `track:${o.id}`;
  return null;
}

/** What a stand-in logs of an argument. @param {import('./types').Golden} golden @returns {(v: unknown) => string} */
function argumentText(golden) {
  /** @type {(v: unknown) => string} */
  const fmt = (v) => {
    if (v === null) return 'null';
    if (v === undefined) return 'undefined';
    if (typeof v === 'function') return 'fn';
    if (typeof v === 'string') return JSON.stringify(v);
    if (typeof v !== 'object') return String(v);
    /** @type {Looked} */
    const o = v;
    if (typeof o.nodeType === 'number') return nodeText(o);
    if (Array.isArray(o)) return `[${o.map(fmt).join(', ')}]`;
    const named = namedText(o);
    if (named !== null) return named;
    const text = JSON.stringify(golden.cloneArg(o));
    return text.length > 240 ? `${text.slice(0, 240)}...` : text;
  };
  return fmt;
}

/** A menu row as the log writes it: a separator, a heading, or a label with what it carries and its submenu. @param {import('./types').MenuItem} item @returns {string} */
function menuRow(item) {
  if (item.sep) return '-';
  if (item.head) return `# ${item.head}`;
  const hint = item.hint ? ` (${item.hint})` : '';
  const icon = item.icon ? ' *' : '';
  const disabled = item.disabled ? ' [disabled]' : '';
  const submenu = item.submenu ? ` > [${item.submenu.map(menuRow).join(' | ')}]` : '';
  return `${item.label}${hint}${icon}${disabled}${submenu}`;
}

/** A menu row by its name alone: a separator, a heading or a label. @param {{ sep?: boolean, head?: string, label: string }} item */
function rowName(item) {
  if (item.sep) return '-';
  return item.head ? `# ${item.head}` : item.label;
}

module.exports = { nodeText, argumentText, menuRow, rowName };
