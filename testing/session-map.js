// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A made-up map of sessions, for the tests of shared/src/session-map.
const MINUTE = 60_000;
const NOW = 1_000 * MINUTE;

const SHOP = { id: 'shop', name: 'Fernwood Shop' };
const API = { id: 'api', name: 'Tidewater API' };
const YOU = { kind: 'user', name: 'You' };

/** A session that moved `minutes` ago. */
const session = (/** @type {string} */ id, /** @type {number} */ minutes, /** @type {Record<string, unknown>} */ over = {}) => ({
  id,
  title: `Title of ${id}`,
  project: SHOP,
  state: 'idle',
  track: null,
  agent: null,
  squad: null,
  cli: 'claude',
  model: null,
  startedAt: NOW - minutes * MINUTE - MINUTE,
  at: NOW - minutes * MINUTE,
  messages: 0,
  context: null,
  memory: null,
  pullRequest: null,
  from: null,
  origin: YOU,
  ...over,
});
const from = (/** @type {string} */ sessionId, link = 'started') => ({ from: { sessionId, link } });
const question = (/** @type {string} */ id, /** @type {string} */ sessionId, /** @type {Record<string, unknown>} */ over = {}) => ({ id, sessionId, agent: { id: 'dba', name: 'Database' }, cli: 'codex', text: 'Which columns hold money?', at: NOW - 5 * MINUTE, outcome: 'answered', ...over });
const thing = (/** @type {string} */ id, /** @type {string} */ sessionId, /** @type {Record<string, unknown>} */ over = {}) => ({ id, sessionId, kind: 'file', name: `${id}.ts`, place: `src/${id}.ts`, note: 'Edited', at: null, ...over });

const words = {
  ago: (/** @type {number} */ at) => `${(NOW - at) / MINUTE}m ago`,
  cli: (/** @type {string} */ cli) => cli.charAt(0).toUpperCase() + cli.slice(1),
  bytes: (/** @type {number} */ bytes) => `${bytes / 1_000_000} MB`,
};

module.exports = { API, MINUTE, NOW, SHOP, from, question, session, thing, words };
