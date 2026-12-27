// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// What the modules of closed-scenarios.js share: the SCENARIOS they add to, how one runs, and the helpers for the closed cards.

const { loadOverviewPage } = require('../r18a/overview-page');
const { runPage, saved, legacyExists, must } = require('./common');

/** Whether the legacy script is the one under test (phase A) or the module has replaced it (phase B). */
const legacyClosed = () => legacyExists('session-overview-closed.js');

/** @type {Record<string, import('./types').Scenario>} */
const SCENARIOS = {};

const CARDS = '.ov-cards';
const closedOpts = (/** @type {import('./types').OverviewOptions} */ more = {}) =>
  /** @satisfies {import('./types').OverviewOptions} */ ({
    ready: true,
    visibleCount: 2,
    state: () => 'closed',
    localStorage: saved({ includeClosed: true, layout: { mode: 'grid-down' } }),
    ...more,
  });

const run = (/** @type {import('./types').Golden} */ golden, /** @type {import('./types').OverviewOptions} */ opts, /** @type {import('./types').Body<import('./types').OverviewPage>} */ body) => runPage(golden, loadOverviewPage(golden, opts), body, CARDS);

/** The IntersectionObserver the closed cards are watched by (the last one made). @param {import('./types').OverviewPage} page */
const closedObserver = (page) => {
  const all = page.env.observers.filter((o) => o.type === 'IntersectionObserver');
  return all.length ? must(all[all.length - 1]).observer : null;
};

/** The observer says these cards are (not) in view. @param {import('./types').OverviewPage} page @param {string[]} ids */
function seen(page, ids, isIntersecting = true) {
  const observer = closedObserver(page);
  must(observer).callback(ids.map((id) => ({ target: page.card(id), isIntersecting })));
}

/** The observer says these elements are in view. @param {import('./types').OverviewPage} page @param {Element[]} targets */
function observed(page, targets) {
  must(closedObserver(page)).callback(targets.map((target) => ({ target, isIntersecting: true })));
}

/** A session added while the page is open. @param {import('./types').OverviewPage} page @param {number} i @param {object} [more] */
function addSession(page, i, more = {}) {
  const session = page.w.__makeSession(i, more);
  page.w.sessionMap.set(session.sessionId, session);
  page.w.__syncFolders();
  return session;
}

/** What the previews on the page show: the text of each card that has one. @param {import('./types').OverviewPage} page */
const previews = (page) => Object.fromEntries([...page.doc.querySelectorAll('.ov-card.closed')].map((el) => [must(page.short(el.dataset.sessionId)), el.querySelector('.ov-preview-text').hidden ? null : el.querySelector('.ov-preview-text').textContent]));

/** Which cards are drawn, in order: closed ones by id, live ones, "+ N older" cards. @param {import('./types').OverviewPage} page */
const drawn = (page) =>
  [...page.doc.querySelectorAll('.ov-card, .ov-older-card')].map((el) => {
    if (el.classList.contains('ov-older-card')) return el.textContent;
    const mark = el.classList.contains('closed') ? ' closed' : '';
    return `${page.short(el.dataset.sessionId)}${mark}`;
  });

/** The api asks `getSessionPreviews`: a canned answer made per call from `script` (a list of behaviours) or the default text. @param {import('./types').PreviewAnswer[]} script */
const previewApi = (script) => ({
  getSessionPreviews: (/** @type {string[]} */ ids) => {
    const next = script.shift();
    return next ? next(ids) : Promise.resolve(Object.fromEntries(ids.map((id) => [id, `Last message of ${id.split('-')[0]}`])));
  },
});

module.exports = { SCENARIOS, closedOpts, run, closedObserver, seen, observed, addSession, previews, drawn, previewApi, legacyClosed };
