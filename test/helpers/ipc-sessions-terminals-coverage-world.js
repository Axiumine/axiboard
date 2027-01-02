// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What ipc-sessions-terminals.coverage.test.js and ipc-sessions-terminals-stop.coverage.test.js share.

const srcPaths = require('../../testing/paths');
const { recorder } = require('../../testing/ipc-recorder');
const { memoryDatabase } = require('../../testing/memory-sqlite');

const load = (name) => require(srcPaths.file(name));

function sessionsRig(over = {}) {
  const rec = recorder();
  const log = [];
  const rows = new Map([
    ['s1', { runtime: 'claude', summary: 'Fix the bug' }],
    ['s2', { runtime: 'codex' }],
    ['bad', { runtime: 'claude', summary: 'unreadable' }],
  ]);
  const ctx = {
    activeSessions: new Map(),
    dbModule: {
      searchSessionIds: (query, ids) => ({ ids: [query, ids] }),
      searchSessionBodyIds: (query) => ({ body: query }),
      getMessageWindows: (ids) => ids.map((sessionId) => ({ sessionId, raw: `raw-${sessionId}` })),
      database: memoryDatabase(),
    },
    frontSessionId: null,
    getCachedSession: (id) => rows.get(id),
    log: { error: (...args) => log.push(['error', ...args]) },
    mainWindow: null,
    messageSearch: {
      search: async (query, options) => ({ windows: [query, options] }),
      find: async (query, options, windowId) => {
        if (query === '(') throw new Error('Not a valid regular expression');
        return [query, options, windowId];
      },
    },
    messageWindows: {
      lastMessageText: (windows, max) => `${windows.parsed}:${max}`,
      parseMessageWindows: (row) => ({ parsed: row.raw }),
    },
    notifyRendererProjectsChanged: (scope) => log.push(['changed', scope]),
    opencodeTools: { stop: () => null },
    // The reads of a transcript, on the transcript worker: here they answer for the row they are asked about.
    transcripts: {
      entries: async (row) => {
        if (row.summary === 'unreadable') throw new Error('cannot read');
        return [{ text: 'a' }, { text: 'b' }];
      },
      lastAssistant: async (row) => {
        if (row.summary === 'unreadable') throw new Error('cannot read');
        return { text: 'a+b', truncated: true };
      },
      since: async (row, cursor) => {
        if (row.summary === 'unreadable') throw new Error('cannot read since');
        return { entries: [{ text: row.runtime }], cursor: cursor + 10, harness: row.runtime };
      },
      tail: async (row, count) => {
        if (row.summary === 'unreadable') throw new Error('cannot read since');
        return { entries: [{ text: row.runtime }], earlier: 0, before: 1, cursor: 10, asked: count };
      },
      end: async (row, count) => {
        if (row.summary === 'unreadable') throw new Error('cannot read since');
        return { entries: [{ text: row.runtime }, { text: 'last' }], cursor: 10, messages: 1, asked: count };
      },
      place: async (row, shown) => {
        if (row.summary === 'unreadable') throw new Error('cannot read since');
        return { before: 3, earlier: 2, asked: shown };
      },
      before: async (row, before, count) => {
        if (row.summary === 'unreadable') throw new Error('cannot read since');
        return { before: 1, asked: [before, count] };
      },
    },
    searchByType: (type, query, { limit, titleOnly }) => ({ search: [type, query, limit, titleOnly] }),
    sideQuestions: (id) => [{ side: id }],
    sessionAlerts: { noticesChanged: (notices) => log.push(['alerts', notices]), refresh: () => log.push('refresh') },
    sessionLauncher: { launch: (spec, trusted) => ({ launched: spec, trusted }) },
    sessionNotices: { publish: (notices) => log.push(['publish', notices]) },
    sessionsReady: Promise.resolve(),
    sessionStates: (active) => ({ count: active.size }),
    setArchived: (id, value) => log.push(['archived', id, value]),
    setName: (id, name) => log.push(['name', id, name]),
    setPinnedOrder: (ids) => log.push(['pinned', ids]),
    STOP_NOT_CONFIRMED: 'not confirmed',
    toggleStar: (id) => ({ starred: id }),
    updateSearchTitle: (id, type, title) => log.push(['title', id, type, title]),
    ...over,
  };
  load('ipc/sessions').register(rec.ipcMain, ctx);
  return { rec, log, ctx };
}

module.exports = { load, sessionsRig };
