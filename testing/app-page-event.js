// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The event Electron gives a handler, as src/main/ipc/app-page.ts reads it: by default the call of the main window's page.
const { pathToFileURL } = require('node:url');
const paths = require('./paths');

/** @type {typeof import('../src/main/app-paths')} */
const appPaths = require(paths.file('src/main/app-paths'));

const pageUrl = (name = 'index.html') => pathToFileURL(appPaths.page(name)).href;

/** @param {{ type?: string, url?: string, parent?: object | null, frame?: object | null }} [event] */
function appPageEvent({ type = 'window', url = pageUrl(), parent = null, frame = { url, parent } } = {}) {
  return { sender: { id: 1, getType: () => type }, senderFrame: frame };
}

module.exports = { appPageEvent, pageUrl };
