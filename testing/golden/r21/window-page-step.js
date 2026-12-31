// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// What the driver of window-page.js reads of its two windows: what an event goes to, and how a step writes them.

/** What `target` names in a window: the window, its document, its body, or the element itself. @param {import('./types').SidebarWindow} win @param {import('./types').FireTarget} target */
function targetIn(win, target) {
  if (target === 'window') return win;
  if (target === 'document') return win.document;
  return target === 'body' ? win.document.body : target;
}

/** A step's HTML: an icon is one line, its size and the start of its first path say which it is. @param {string} text */
function squeeze(text) {
  return text.replace(/^( *)<svg ([^>]*)>\n[\s\S]*?\n\1<\/svg>$/gm, (/** @type {string} */ _all, /** @type {string} */ pad, /** @type {string} */ attrs) => {
    const d = /<path d="([^"]{0,16})/.exec(_all);
    const size = /(?:^| )width="(\d+)"/.exec(attrs);
    return `${pad}<svg size="${size ? size[1] : ''}" d="${d ? d[1] : ''}"></svg>`;
  });
}

/** What a step says of the sidebar's window. @param {import('./types').SidebarWindow} child */
function childLook(child) {
  return {
    title: child.document.title,
    doctype: child.document.doctype ? child.document.doctype.name : null,
    compatMode: child.document.compatMode,
    closed: !!child.closed,
  };
}

module.exports = { targetIn, squeeze, childLook };
