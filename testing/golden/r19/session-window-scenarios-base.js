// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// What the modules of session-window-scenarios.js share: the SCENARIOS they add to, how one runs, and its helpers.

const { loadSessionWindowPage } = require('./session-window-page');
const { runPage, legacyExists } = require('./common');

/** Whether the legacy script is the one under test (phase A) or the module has replaced it (phase B). */
const legacySessionWindow = () => legacyExists('session-window.js');

/** @type {Record<string, (golden: typeof import('../index')) => Promise<object>>} */
const SCENARIOS = {};

const run = (/** @type {typeof import('../index')} */ golden, /** @type {import('./types').SessionWindowPageOptions} */ opts, /** @type {import('./types').Body} */ body) => runPage(golden, loadSessionWindowPage(golden, opts), body);
/** A session window for S1. @param {typeof import('../index')} golden @param {import('./types').SessionWindowPageOptions} opts @param {import('./types').Body} body */
const runWindow = (golden, opts, body) => run(golden, { window: 'session', sessionId: 'S1', ...opts }, body);

/** Several pages in one scenario: each `[label, opts, body]` runs on a page of its own; the steps carry the label. */
async function runEach(/** @type {typeof import('../index')} */ golden, /** @type {Array<[string, import('./types').SessionWindowPageOptions, import('./types').Body]>} */ list) {
  /** @type {import('./types').Step[]} */
  const steps = [];
  for (const [label, opts, body] of list) {
    const out = await run(golden, opts, body);
    for (const step of out.steps) steps.push({ ...step, step: `${label}: ${step.step}` });
  }
  return { steps };
}

const FUNCTIONS = [
  'beginTerminalReplay',
  'endTerminalReplay',
  'onTerminalReplayed',
  'holdTerminalReplies',
  'releaseTerminalReplies',
  'muteTerminalInput',
  'readSessionRekeys',
  'rememberSessionRekey',
  'currentSessionId',
  'dropStaleWindowLayouts',
  'sessionToOpen',
  'startSessionWindow',
  'installSessionWindowChrome',
  'relayToMainWindow',
  'launchFromSessionWindow',
  'terminalFromSessionWindow',
  'adoptMovedSession',
  'leaveSessionWindow',
];
const typesOf = (/** @type {import('./types').SessionWindow} */ w) => FUNCTIONS.map((name) => `${name}: ${w.eval('typeof ' + name)}`);

const PROJECT = { projectPath: '/demo/app', name: 'App' };
const NEW_STATE = { sessionId: 'N1', projectPath: '/demo/app', projectId: 'p1', trackId: 't1', runtime: 'codex' };

module.exports = { SCENARIOS, run, runWindow, runEach, typesOf, PROJECT, NEW_STATE, legacySessionWindow };
