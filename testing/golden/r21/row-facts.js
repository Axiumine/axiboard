// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// What the second line of a session's row asks of the projects' helpers, on the page of sessions-page.js.

/** @param {import('./types').SessionsWindow} w */
function standForRowFacts(w) {
  // What a session is doing, in the order the helpers look (views/projects/helpers-status.ts, sessionActivity).
  w.sessionActivity = ({ sessionId }) => {
    if (w.attentionSessions.has(sessionId)) return 'attention';
    const isRunning = w.activePtyIds.has(sessionId);
    if (isRunning && w.sessionBusyState.get(sessionId)) return 'running';
    if (isRunning && w.sessionSubagentState.get(sessionId)) return 'subagent';
    if (w.responseReadySessions.has(sessionId)) return 'ready';
    return isRunning ? 'idle' : '';
  };
  w.trackTagHtml = (_project, track) => `<span class="pane-tag">${track.name}</span>`;
}

module.exports = { standForRowFacts };
