// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// What a reader of the Overview's sources (src/main/overview/readers/) is given to read with, for the tests: by itself, or
// through the real hub (hub.ts), with a clock that only the test moves.
const paths = require('./paths');
const { partly } = require('./stand-in');

/** @type {typeof import('../src/main/overview/reading')} */
const { checked, SourceError } = require(paths.file('src/main/overview/reading'));
/** @type {typeof import('../src/main/overview/hub')} */
const { createSourceHub } = require(paths.file('src/main/overview/hub'));

/**
 * @typedef {Record<string, (...args: any[]) => unknown>} Answers what each channel answers, by its arguments
 * @typedef {import('../src/main/overview/reading').OverviewRepo} OverviewRepo
 * @typedef {import('../src/main/overview/reading').SourceReaders} SourceReaders
 * @typedef {import('../src/main/overview/github-limit').GitHubLimit} GitHubLimit
 */

const PROJECT = { id: 'p1', name: 'App', root: '/w/app', folders: ['/w/docs'] };
const NOW = Date.UTC(2026, 11, 16, 12);

/**
 * @param {string} host
 * @param {string} slug
 * @param {string} [path]
 * @returns {OverviewRepo}
 */
const repoOn = (host, slug, path = `/w/${slug.split('/').at(-1)}`) => ({ path, name: slug.split('/').at(-1) ?? slug, key: `${host}/${slug}`, on: { host, slug, remote: 'origin' } });

/**
 * The tools of one read: `asked` has every question, and `answers` what it is answered.
 * @param {{ answers?: Answers, repos?: Partial<Record<string, OverviewRepo[]>>, last?: unknown, maxAge?: number, now?: () => number }} [given]
 */
function readTools({ answers = {}, repos = {}, last = null, maxAge = 60_000, now = () => NOW } = {}) {
  /** @type {unknown[][]} */
  const asked = [];
  /** @type {unknown[]} */
  const early = [];
  const tools = {
    ask: async (/** @type {string} */ channel, /** @type {unknown[]} */ ...args) => {
      asked.push([channel, ...args]);
      const answer = answers[channel];
      if (!answer) throw new Error(`nobody answers ${channel}`);
      return checked(await answer(...args));
    },
    maxAge,
    last: last === null ? null : { value: last, readAt: NOW - 60_000 },
    soFar: (/** @type {unknown} */ value) => {
      early.push(value);
    },
    repos: async (/** @type {string} */ service) => repos[service] ?? [],
    watch: async () => undefined,
    sessionIds: () => new Set(),
    now,
  };
  return { tools, asked, early };
}

/**
 * @param {Partial<SourceReaders>} readers
 * @param {{ ask?: (channel: string, ...args: any[]) => unknown, project?: typeof PROJECT, limit?: GitHubLimit, chosenRemotes?: () => any[], ownerOf?: (id: string) => string | null | undefined }} [given]
 */
function hubOf(readers, { ask = () => null, project = PROJECT, limit, chosenRemotes = () => [], ownerOf = () => undefined } = {}) {
  const clock = { now: NOW };
  /** @type {string[]} */
  const warned = [];
  /** @type {GitHubLimit} */
  const untouched = { guard: (_channel, _args, call) => call() };
  const hub = createSourceHub({
    readers: partly(readers),
    ask,
    chosenRemotes,
    limit: limit ?? untouched,
    projectOf: (id) => (id === project.id ? project : null),
    emit: () => undefined,
    now: () => clock.now,
    sessions: { idsOf: () => new Set(), ownerOf },
    watch: async () => undefined,
    warn: (message) => {
      warned.push(message);
    },
  });
  return { hub, clock, warned, read: (/** @type {string} */ source, /** @type {{ force?: boolean }} */ opts = {}) => hub.read(project.id, source, opts) };
}

module.exports = { hubOf, NOW, PROJECT, readTools, repoOn, SourceError };
