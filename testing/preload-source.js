// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The preload's text for the tests that look in it for the channels a window
// calls (`ipcRenderer.invoke('channel'`). Since C1 most members are rows of
// src/common/ipc/api-table.ts, built into the same ipcRenderer calls at run
// time (test/ipc-contract.test.js proves it): this gives src/preload/index.ts
// followed by one line per row, written as the legacy preload wrote that
// member: `name: (a, b) => ipcRenderer.invoke('channel', a, b),`.
const fs = require('fs');
const paths = require('./paths');

/** @typedef {{ kind: string, channel: string, args: readonly string[] }} Row */

/** @returns {string} */
function preloadSource() {
  const text = fs.readFileSync(paths.file('src/preload/index.ts'), 'utf8');
  /** @type {{ API_TABLE: Record<string, Row> }} */
  const { API_TABLE: table } = require(paths.file('src/common/ipc/api-table.ts'));
  const rows = Object.entries(table).map(([name, { kind, channel, args }]) => {
    const list = args.join(', ');
    const passed = args.map((a) => `, ${a}`).join('');
    if (kind === 'on') {
      return `  ${name}: (callback) => { ipcRenderer.on('${channel}', (_event${passed}) => callback(${list})); },`;
    }
    return `  ${name}: (${list}) => ipcRenderer.${kind}('${channel}'${passed}),`;
  });
  return `${text}\n// api-table.ts, as the calls it makes:\n${rows.join('\n')}\n`;
}

module.exports = { preloadSource };
