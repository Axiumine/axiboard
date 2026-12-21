// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The closed sessions' cards of the Session Overview (session-overview-closed.js;
// later views/overview/closed): 0, 1 and many closed sessions, "Include closed"
// and a search, the last-message previews (the IntersectionObserver, the batches
// of getSessionPreviews, an empty answer, a failing call, `modified` changing),
// Resume, the menus (⋯, right click, "+n earlier"), "+ N older", the keys and
// the page closing. Driven through the page's globals and DOM events
// (r18a/overview-page.js), so the same scenarios run before and after the
// conversion (test/overview-closed-golden.test.js).
// Goldens: testing/golden/r18b/__goldens__/closed-*.json.
//
// What a module has to keep (found by reading the legacy file):
// 1. The card is `div.grid-card.ov-card.closed[data-session-id]` with tabindex -1,
//    its header `.grid-card-header.ov-card-header` holding, in this order: dot
//    (`grid-card-dot stopped`), name, chips folder / project / launch / cli (cli
//    hidden when grouped by CLI), `ov-card-spacer`, the Resume button
//    (`.ov-resume-btn`, a play icon and a span "Resume") and `.ov-btn.ov-btn-more`
//    (title and aria-label "More"); then `.ov-preview` with `.ov-preview-text`
//    (hidden without text) and `.ov-preview-meta` (count, time, `.ov-earlier-btn`
//    hidden without earlier sessions). `hidden`, `disabled` and `textContent` are
//    set imperatively on every draw.
// 2. The "+ N older" card is a `button.ov-older-card` with a title.
// 3. The IntersectionObserver is made with the first closed card drawn, watches
//    every closed card, and is disconnected and dropped when the page closes
//    (the next page makes another). The previews kept stay across closes.
// 4. A preview is asked for in a batch: 60 ms after the first card in view, 40
//    ids per call, asked ids are not asked again until answered; an empty or
//    failed answer is asked again no sooner than 60 s later (when a draw or the
//    observer asks) and a changed `modified` asks again at once.
const { loadOverviewPage, mouse, key } = require('../r18a/overview-page');
const { runPage, saved, legacyExists, GOLDENS, must } = require('./common');

/** Whether the legacy script is the one under test (phase A) or the module has replaced it (phase B). */
const legacyClosed = () => legacyExists('session-overview-closed.js');

/** @type {Record<string, import('./types').Scenario>} */
const SCENARIOS = {};

const CARDS = '.ov-cards';
const closedOpts = (/** @type {import('./types').OverviewOptions} */ more = {}) => /** @satisfies {import('./types').OverviewOptions} */ ({
  ready: true, visibleCount: 2, state: () => 'closed',
  localStorage: saved({ includeClosed: true, layout: { mode: 'grid-down' } }),
  ...more,
});

const run = (/** @type {import('./types').Golden} */ golden, /** @type {import('./types').OverviewOptions} */ opts, /** @type {import('./types').Body<import('./types').OverviewPage>} */ body) => runPage(golden, loadOverviewPage(golden, opts), body, CARDS);

/** The IntersectionObserver the closed cards are watched by (the last one made). @param {import('./types').OverviewPage} page */
const closedObserver = page => {
  const all = page.env.observers.filter(o => o.type === 'IntersectionObserver');
  return all.length ? must(all[all.length - 1]).observer : null;
};

/** The observer says these cards are (not) in view. @param {import('./types').OverviewPage} page @param {string[]} ids */
function seen(page, ids, isIntersecting = true) {
  const observer = closedObserver(page);
  must(observer).callback(ids.map(id => ({ target: page.card(id), isIntersecting })));
}

/** The observer says these elements are in view. @param {import('./types').OverviewPage} page @param {Element[]} targets */
function observed(page, targets) {
  must(closedObserver(page)).callback(targets.map(target => ({ target, isIntersecting: true })));
}

/** A session added while the page is open. @param {import('./types').OverviewPage} page @param {number} i @param {object} [more] */
function addSession(page, i, more = {}) {
  const session = page.w.__makeSession(i, more);
  page.w.sessionMap.set(session.sessionId, session);
  page.w.__syncFolders();
  return session;
}

/** What the previews on the page show: the text of each card that has one. @param {import('./types').OverviewPage} page */
const previews = page => Object.fromEntries([...page.doc.querySelectorAll('.ov-card.closed')]
  .map(el => [must(page.short(el.dataset.sessionId)), el.querySelector('.ov-preview-text').hidden ? null : el.querySelector('.ov-preview-text').textContent]));

/** Which cards are drawn, in order: closed ones by id, live ones, "+ N older" cards. @param {import('./types').OverviewPage} page */
const drawn = page => [...page.doc.querySelectorAll('.ov-card, .ov-older-card')]
  .map(el => (el.classList.contains('ov-older-card') ? el.textContent : `${page.short(el.dataset.sessionId)}${el.classList.contains('closed') ? ' closed' : ''}`));

/** The api asks `getSessionPreviews`: a canned answer made per call from `script` (a list of behaviours) or the default text. @param {import('./types').PreviewAnswer[]} script */
const previewApi = script => ({
  getSessionPreviews: (/** @type {string[]} */ ids) => {
    const next = script.shift();
    return next ? next(ids) : Promise.resolve(Object.fromEntries(ids.map(id => [id, `Last message of ${id.split('-')[0]}`])));
  },
});

// ---- 0, 1 and many closed sessions ----

SCENARIOS['zero'] = golden => run(golden, closedOpts({ sessions: 0 }), async (page, add) => {
  const { w, env } = page;
  w.openSessionOverview();
  await env.settle();
  add('Include closed with no session at all: no card', { drawn: drawn(page) });
  w.setOverviewSearch({ query: 'none', ids: new w.Set() });
  await env.settle();
  add('a search with no result', { drawn: drawn(page) });
});

SCENARIOS['live-only'] = golden => run(golden, closedOpts({ sessions: 3, state: () => 'running' }), async (page, add) => {
  const { w, env } = page;
  w.openSessionOverview();
  await env.settle();
  add('Include closed with live sessions only: no closed card, no observer', { drawn: drawn(page), observer: !!closedObserver(page) });
  w.setOverviewPrefs({ includeClosed: false });
  await env.settle();
  add('Include closed off', { drawn: drawn(page) });
});

SCENARIOS['one'] = golden => run(golden, closedOpts({ sessions: 1, results: previewApi([]) }), async (page, add) => {
  const { w, env, ids } = page;
  w.openSessionOverview();
  await env.settle();
  add('one closed session: its card, no preview yet', { drawn: drawn(page), observer: !!closedObserver(page) });
  seen(page, ids);
  add('the observer says it is in view: asked after a delay, not at once');
  await env.tick(59);
  add('59 ms');
  await env.tick(1);
  add('60 ms: asked, answered', { previews: previews(page) });
  seen(page, ids, false);
  w.refreshSessionOverview();
  add('out of view and drawn again: kept, not asked again', { previews: previews(page) });
});

SCENARIOS['one-no-messages'] = golden => run(golden, closedOpts({ sessions: 1, results: previewApi([]) }), async (page, add) => {
  const { w, env, ids } = page;
  const session = must(w.sessionMap.get(must(ids[0])));
  session.messageCount = 0;
  w.openSessionOverview();
  await env.settle();
  add('no message: no count');
  session.messageCount = 1;
  w.refreshSessionOverview();
  add('1 message');
  session.messageCount = 250;
  session.archived = true;
  w.setOverviewPrefs({ showArchived: true });
  await env.settle();
  add('250 messages, archived (shown with Show archived)');
});

SCENARIOS['many-older'] = golden => run(golden, closedOpts({ sessions: 9, state: (/** @type {number} */ i) => (i < 2 ? 'running' : 'closed'), results: previewApi([]) }), async (page, add) => {
  const { w, doc, env, ids } = page;
  w.openSessionOverview();
  await env.settle();
  add('2 live cards, 2 closed and "+ 5 older"', { drawn: drawn(page), expanded: w.eval('[...overviewExpanded]') });
  doc.querySelector('.ov-older-card').click();
  await env.settle();
  add('"+ N older" shows them all', { drawn: drawn(page), expanded: w.eval('[...overviewExpanded]') });
  w.refreshSessionOverview();
  add('a later draw keeps them', { drawn: drawn(page) });
  w.closeSessionOverview('page');
  w.openSessionOverview();
  await env.settle();
  add('the page closed and opened again: still all shown (kept until the app quits)', { drawn: drawn(page), expanded: w.eval('[...overviewExpanded]') });
  seen(page, [must(ids[8])]);
  await env.tick(60);
  add('the last card in view is asked for its preview', { previews: previews(page) });
});

SCENARIOS['older-per-group'] = golden => run(golden, closedOpts({
  sessions: 10, state: (/** @type {number} */ i) => (i < 1 ? 'running' : 'closed'), visibleCount: 1,
  localStorage: saved({ includeClosed: true, layout: { mode: 'grid-down' }, group: { by: 'folder' } }),
}), async (page, add) => {
  const { w, doc, env } = page;
  w.openSessionOverview();
  await env.settle();
  add('grouped by folder: each group has its own "+ N older"', { drawn: drawn(page), expanded: w.eval('[...overviewExpanded]') });
  const olders = [...doc.querySelectorAll('.ov-older-card')];
  must(olders[1]).click();
  await env.settle();
  add('the second group shows all, the others keep theirs', { drawn: drawn(page), expanded: w.eval('[...overviewExpanded]') });
  w.setOverviewPrefs({ group: { by: 'cli' } });
  await env.settle();
  add('grouped by CLI: the cli chip is hidden on the cards', { drawn: drawn(page), expanded: w.eval('[...overviewExpanded]') });
  w.setOverviewPrefs({ group: { by: 'none' } });
  await env.settle();
  add('no grouping', { drawn: drawn(page) });
});

// ---- Include closed, search ----

SCENARIOS['include-closed'] = golden => run(golden, closedOpts({ sessions: 5, state: (/** @type {number} */ i) => (i < 2 ? 'running' : 'closed'), visibleCount: 10 }), async (page, add) => {
  const { w, env } = page;
  w.openSessionOverview();
  await env.settle();
  add('closed cards after the live ones', { drawn: drawn(page) });
  w.setOverviewPrefs({ includeClosed: false });
  await env.settle();
  add('Include closed off: the closed cards are pruned', { drawn: drawn(page) });
  w.setOverviewPrefs({ includeClosed: true });
  await env.settle();
  add('on again', { drawn: drawn(page) });
  w.setOverviewSearch({ query: 'sess', ids: new w.Set([must(page.ids[0]), must(page.ids[3])]) });
  await env.settle();
  add('a search lists the closed sessions it found', { drawn: drawn(page) });
  w.setOverviewPrefs({ includeClosed: false });
  await env.settle();
  add('a search lists closed ones even with Include closed off', { drawn: drawn(page) });
  w.setOverviewSearch(null);
  await env.settle();
  add('the search ended: only the live ones', { drawn: drawn(page) });
});

SCENARIOS['search-leave-out'] = golden => run(golden, closedOpts({ sessions: 4, visibleCount: 10, localStorage: saved({ includeClosed: false, layout: { mode: 'grid-down' } }) }), async (page, add) => {
  const { w, doc, env, ids, log } = page;
  w.setOverviewSearch({ query: 'sess', ids: new w.Set(ids) });
  w.openSessionOverview();
  await env.settle();
  add('a search over four closed sessions', { drawn: drawn(page) });
  doc.querySelector(`.ov-card[data-session-id="${must(ids[1])}"] .ov-btn-more`).click();
  const labels = (/** @type {import('./types').MenuItem[]} */ items) => items.map(i => (i.sep ? '-' : i.label));
  add('⋯ during a search: the menu has "Leave out of this search"', { labels: labels(w.lastMenu) });
  must(w.lastMenu.find(i => i.label === 'Leave out of this search')).onClick();
  await env.settle();
  add('left out: the card is gone', { drawn: drawn(page), log: log.slice() });
});

// ---- Previews ----

SCENARIOS['previews-batch'] = golden => run(golden, closedOpts({ sessions: 43, visibleCount: 60, results: previewApi([]) }), async (page, add) => {
  const { w, env, ids, doc } = page;
  w.openSessionOverview();
  await env.settle();
  const last = `.ov-card[data-session-id="${must(ids[42])}"]`;
  add('43 closed cards drawn', { count: doc.querySelectorAll('.ov-card.closed').length }, last);
  seen(page, ids.slice(0, 20));
  seen(page, ids.slice(20));
  add('all in view, in two callbacks', {}, last);
  await env.tick(60);
  add('one flush after the delay: 40 ids then 3, in this order', { shown: Object.values(previews(page)).filter(Boolean).length }, last);
  seen(page, ids);
  await env.tick(1000);
  add('seen again: nothing is asked twice', { shown: Object.values(previews(page)).filter(Boolean).length }, last);
});

SCENARIOS['previews-later-cards'] = golden => run(golden, closedOpts({ sessions: 4, visibleCount: 10, results: previewApi([]) }), async (page, add) => {
  const { w, env, ids } = page;
  w.openSessionOverview();
  await env.settle();
  seen(page, [must(ids[0])]);
  await env.tick(30);
  seen(page, [must(ids[1])]);
  await env.tick(30);
  add('the first asked at 60 ms (the second joined before the flush)', { previews: previews(page) });
  seen(page, [must(ids[2]), must(ids[3])]);
  await env.tick(60);
  add('later cards in view: a batch of their own', { previews: previews(page) });
  seen(page, [must(ids[3])], false);
  addSession(page, 30, { name: 'New closed', modified: new Date(Date.UTC(2025, 11, 31, 13, 0, 0)).toISOString() });
  w.refreshSessionOverview();
  await env.settle();
  add('a new closed session: its card, no preview until it is in view', { previews: previews(page), drawn: drawn(page) });
});

SCENARIOS['previews-empty-retry'] = golden => {
  /** @type {import('./types').PreviewAnswer[]} */
  const script = [
    () => Promise.resolve({}),
    () => Promise.resolve({ 'S1-0000-aaaa-bbbb': '' }),
    ids => Promise.resolve(Object.fromEntries(ids.map(id => [id, `Now read: ${id.split('-')[0]}`]))),
  ];
  return run(golden, closedOpts({ sessions: 1, results: previewApi(script) }), async (page, add) => {
    const { w, env, ids } = page;
    w.openSessionOverview();
    await env.settle();
    seen(page, ids);
    await env.tick(60);
    add('the index has not read it yet: an empty answer, no preview', { previews: previews(page) });
    await env.tick(30000);
    w.refreshSessionOverview();
    await env.tick(100);
    add('30 s later, drawn again: not asked yet', { previews: previews(page) });
    await env.tick(30000);
    w.refreshSessionOverview();
    await env.tick(100);
    add('60 s after the answer, in view and drawn again: asked again (empty again)', { previews: previews(page) });
    await env.tick(60000);
    seen(page, ids);
    await env.tick(100);
    add('60 s later, the observer says it is in view: asked, answered', { previews: previews(page) });
  });
};

SCENARIOS['previews-failing'] = golden => {
  /** @type {import('./types').PreviewAnswer[]} */
  const script = [
    () => Promise.reject(new Error('index busy')),
    ids => Promise.resolve(Object.fromEntries(ids.map(id => [id, `Second try: ${id.split('-')[0]}`]))),
  ];
  return run(golden, closedOpts({ sessions: 2, results: previewApi(script) }), async (page, add) => {
    const { w, env, ids } = page;
    w.openSessionOverview();
    await env.settle();
    seen(page, ids);
    await env.tick(60);
    add('a call that fails: logged, kept as "none yet"', { previews: previews(page), console: env.console.splice(0) });
    await env.tick(60000);
    seen(page, ids);
    await env.tick(100);
    add('asked again after a minute: both answered', { previews: previews(page) });
  });
};

SCENARIOS['previews-no-api'] = golden => run(golden, closedOpts({ sessions: 1, results: previewApi([]) }), async (page, add) => {
  const { w, env, ids } = page;
  w.openSessionOverview();
  await env.settle();
  const api = w.api;
  w.api = {};
  seen(page, ids);
  await env.tick(60);
  add('no getSessionPreviews on the api (an old preload): nothing asked, no error', { previews: previews(page), console: env.console.splice(0) });
  w.api = api;
  seen(page, ids);
  await env.tick(1000);
  add('the api is back: nothing was kept, so the next time it is in view it is asked and answered', { previews: previews(page) });
});

SCENARIOS['previews-modified'] = golden => run(golden, closedOpts({ sessions: 2, results: previewApi([]) }), async (page, add) => {
  const { w, env, ids } = page;
  w.openSessionOverview();
  await env.settle();
  seen(page, ids);
  await env.tick(60);
  add('both previews read', { previews: previews(page) });
  const session = must(w.sessionMap.get(must(ids[0])));
  session.modified = new Date(Date.UTC(2025, 11, 31, 13, 0, 0)).toISOString();
  w.refreshSessionOverview();
  add('one session was written to (modified changed): its preview is dropped, the other stays', { previews: previews(page) });
  await env.tick(60);
  add('asked again for that one only: new text', { previews: previews(page) });
});

SCENARIOS['previews-not-in-view'] = golden => run(golden, closedOpts({ sessions: 2, results: previewApi([]) }), async (page, add) => {
  const { w, env, ids } = page;
  w.openSessionOverview();
  await env.settle();
  seen(page, ids);
  await env.tick(60);
  add('both read', { previews: previews(page) });
  seen(page, [must(ids[1])], false);
  const written = new Date(Date.UTC(2025, 11, 31, 13, 0, 0)).toISOString();
  must(w.sessionMap.get(must(ids[1]))).modified = written;
  must(w.sessionMap.get(must(ids[0]))).modified = written;
  w.refreshSessionOverview();
  await env.tick(60);
  add('both written to: only the card still in view is asked again', { previews: previews(page) });
  w.closeSessionOverview('page');
  await env.tick(1000);
  add('the page closed: nothing is waited for', { drawn: drawn(page) });
});

SCENARIOS['previews-kept-across-close'] = golden => run(golden, closedOpts({ sessions: 2, results: previewApi([]) }), async (page, add) => {
  const { w, env, ids } = page;
  w.openSessionOverview();
  await env.settle();
  seen(page, ids);
  await env.tick(60);
  add('read', { previews: previews(page) });
  w.closeSessionOverview('page');
  add('closed: the cards are gone', { drawn: drawn(page), observer: !!page.doc.querySelector('.ov-card') });
  w.openSessionOverview();
  await env.settle();
  add('opened again: the previews show at once, nothing is asked', { previews: previews(page) });
  seen(page, ids);
  await env.tick(1000);
  add('in view again: still not asked', { previews: previews(page) });
});

// ---- Resume ----

SCENARIOS['resume'] = golden => {
  /** @type {Array<(value?: undefined) => void>} */
  const opening = [];
  const resolveNext = () => { const resolve = opening.shift(); if (resolve) resolve(); };
  return run(golden, closedOpts({ sessions: 3, visibleCount: 10, results: previewApi([]) }), async (page, add) => {
    const { w, doc, env, ids, log } = page;
    w.openSession = s => { log.push(`openSession ${page.short(s.sessionId)}`); return new w.Promise(resolve => opening.push(resolve)); };
    w.openSessionOverview();
    await env.settle();
    page.snap();
    const button = (/** @type {string} */ id) => page.card(id).querySelector('.ov-resume-btn');
    button(must(ids[1])).click();
    await env.settle();
    add('Resume: the session is adopted, its button disabled, openSession called');
    button(must(ids[1])).click();
    page.card(must(ids[1])).dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    add('Resume again while it opens, and Enter on the card: nothing more');
    await env.settle();
    resolveNext();
    await env.settle();
    add('opened (the stand-in opens nothing): not adopted any more, the button is back');
    const textarea = doc.createElement('textarea');
    page.card(must(ids[0])).appendChild(textarea);
    page.card(must(ids[0])).dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await env.settle();
    add('Enter on the card itself resumes it');
    resolveNext();
    await env.settle();
    page.card(must(ids[2])).dispatchEvent(new w.KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true }));
    textarea.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    add('another key, or Enter from a child: nothing');
    w.closeSessionOverview('page');
    add('the page closed');
  });
};

SCENARIOS['resume-fails'] = golden => run(golden, closedOpts({ sessions: 2, visibleCount: 10 }), async (page, add) => {
  const { w, env, ids, log } = page;
  w.openSession = s => { log.push(`openSession ${page.short(s.sessionId)}`); return Promise.reject(new Error('cannot open')); };
  w.openSessionOverview();
  await env.settle();
  page.snap();
  page.card(must(ids[0])).querySelector('.ov-resume-btn').click();
  await env.settle();
  add('a session that does not open: warned, not left adopted, the button back', { console: env.console.splice(0) });
});

SCENARIOS['resume-opens-live'] = golden => run(golden, closedOpts({ sessions: 3, visibleCount: 10, results: previewApi([]) }), async (page, add) => {
  const { w, env, ids, log } = page;
  w.openSession = async session => {
    log.push(`openSession ${page.short(session.sessionId)}`);
    w.__openTerminal(session.sessionId, session);
    w.activePtyIds.add(session.sessionId);
    w.showSession(session.sessionId);
  };
  w.openSessionOverview();
  await env.settle();
  page.snap();
  page.card(must(ids[1])).querySelector('.ov-resume-btn').click();
  await env.settle();
  await env.tick(50);
  add('Resume: the session opens inside the page, its live card takes the closed card\'s place', { drawn: drawn(page) });
  page.card(must(ids[2])).dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  await env.settle();
  await env.tick(50);
  add('Enter on another closed card does the same', { drawn: drawn(page) });
});

SCENARIOS['resume-closed-page'] = golden => run(golden, closedOpts({ sessions: 2, visibleCount: 10 }), async (page, add) => {
  const { w, env, ids, log } = page;
  w.openSessionOverview();
  await env.settle();
  const card = page.card(must(ids[0]));
  const button = card.querySelector('.ov-resume-btn');
  w.closeSessionOverview('page');
  button.click();
  await env.settle();
  add('a card of a page that closed: Resume does nothing', { log: log.slice() });
});

// ---- Menus ----

SCENARIOS['menus'] = golden => run(golden, closedOpts({ sessions: 3, visibleCount: 10, results: previewApi([]) }), async (page, add) => {
  const { w, env, ids } = page;
  w.openSessionOverview();
  await env.settle();
  page.snap();
  const labels = (/** @type {import('./types').MenuItem[]} */ items) => items.map(i => (i.sep ? '-' : i.label));
  page.card(must(ids[1])).querySelector('.ov-btn-more').click();
  add('⋯: Resume, a separator, the session\'s own items but the splits', { labels: labels(w.lastMenu) });
  page.card(must(ids[1])).dispatchEvent(new w.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 15, clientY: 25 }));
  add('right click: the same menu at the pointer', { labels: labels(w.lastMenu) });
  must(w.lastMenu[0]).onClick();
  await env.settle();
  add('the menu\'s Resume');
  w.setOverviewSearch({ query: 'x', ids: new w.Set(ids) });
  await env.settle();
  page.card(must(ids[2])).querySelector('.ov-btn-more').click();
  add('during a search: "Leave out of this search" last', { labels: labels(w.lastMenu) });
  w.sessionMap.delete(must(ids[0]));
  page.card(must(ids[0])).querySelector('.ov-btn-more').click();
  add('a session the app forgot: the menu is of the card\'s session', { labels: labels(w.lastMenu) });
});

SCENARIOS['earlier'] = golden => run(golden, closedOpts({ sessions: 5, visibleCount: 10, results: previewApi([]) }), async (page, add) => {
  const { w, env, ids, log } = page;
  // Sessions 1, 2, 3 are one conversation (a slug); 4 and 5 are their own.
  for (const i of [0, 1, 2]) must(w.sessionMap.get(must(ids[i]))).slug = 'refactor-the-list';
  w.openSessionOverview();
  await env.settle();
  add('one card for the three sessions of a slug: "+2 earlier"', { drawn: drawn(page) });
  const labels = (/** @type {import('./types').MenuItem[]} */ items) => items.map(i => (i.sep ? '-' : `${i.label}${i.hint ? ` (${i.hint})` : ''}`));
  page.card(must(ids[0])).querySelector('.ov-earlier-btn').click();
  add('"+2 earlier": the earlier ones, newest first, each with its date', { labels: labels(w.lastMenu) });
  must(w.lastMenu[0]).onClick();
  await env.settle();
  add('an earlier session resumed here', { log: log.slice() });
  w.setOverviewSearch({ query: 'x', ids: new w.Set([must(ids[0]), must(ids[1]), must(ids[2])]) });
  await env.settle();
  page.card(must(ids[0])).querySelector('.ov-btn-more').click();
  add('a search: leaving the card out leaves out its earlier sessions too', { labels: labels(w.lastMenu) });
  must(w.lastMenu.find(i => i.label === 'Leave out of this search')).onClick();
  await env.settle();
  add('left out', { drawn: drawn(page) });
});

// ---- Focus and keys ----

SCENARIOS['focus-keys'] = golden => run(golden, closedOpts({
  sessions: 6, visibleCount: 10, state: (/** @type {number} */ i) => (i < 2 ? 'running' : 'closed'), results: previewApi([]),
  localStorage: saved({ includeClosed: true, layout: { mode: 'grid-down', cols: 3, rows: 2 } }),
}), async (page, add) => {
  const { w, doc, env, ids } = page;
  page.geometry.cols = 3;
  w.activeSessionId = must(ids[0]);
  w.openSessionOverview();
  await env.tick(20);
  page.snap();
  w.overviewFocus(must(ids[3]));
  add('overviewFocus of a closed session: its card has the keyboard focus (the live cards stop looking focused)');
  w.overviewFocus('nobody');
  add('overviewFocus of an unknown session');
  const meta = { metaKey: true };
  const press = async (/** @type {string} */ name, /** @type {string} */ keyName, /** @type {KeyboardEventInit} */ mods) => {
    /** @type {KeyboardEvent} */ const event = key(doc.body, keyName, w, mods);
    await env.settle();
    add(name, { defaultPrevented: event.defaultPrevented });
  };
  await press('Cmd+Right moves on to the next closed card', 'ArrowRight', meta);
  await press('Cmd+Down', 'ArrowDown', meta);
  await press('Cmd+Left', 'ArrowLeft', meta);
  await press('Cmd+Shift+] cycles', 'BracketRight', { ...meta, shiftKey: true, code: 'BracketRight' });
  mouse(page.card(must(ids[4])), 'mousedown', w);
  page.card(must(ids[4])).focus();
  add('a click focuses the card: the live cards stop looking focused');
  w.closeSessionOverview('page');
  add('closed: no card to focus');
});

SCENARIOS['focus-closed-card-gone'] = golden => run(golden, closedOpts({ sessions: 3, visibleCount: 10 }), async (page, add) => {
  const { w, env, ids } = page;
  w.openSessionOverview();
  await env.settle();
  page.snap();
  w.overviewFocus(must(ids[1]));
  add('a closed card focused');
  w.setOverviewPrefs({ includeClosed: false });
  await env.settle();
  w.overviewFocus(must(ids[1]));
  add('Include closed off: nothing to focus', { drawn: drawn(page) });
});

// ---- Pruning and unmounting ----

SCENARIOS['prune'] = golden => run(golden, closedOpts({ sessions: 6, visibleCount: 3, results: previewApi([]) }), async (page, add) => {
  const { w, env, ids } = page;
  w.openSessionOverview();
  await env.settle();
  seen(page, ids.slice(0, 3));
  await env.tick(60);
  add('three closed cards and "+ 3 older"', { drawn: drawn(page), previews: previews(page) });
  const gone = page.card(must(ids[1]));
  w.sessionMap.delete(must(ids[1]));
  const second = must(w.cachedAllProjects.find(f => f.sessions.some(s => s.sessionId === must(ids[1]))));
  second.sessions = second.sessions.filter(s => s.sessionId !== must(ids[1]));
  w.refreshSessionOverview();
  await env.settle();
  add('a closed session the app forgot: its card is pruned, another comes up', { drawn: drawn(page) });
  observed(page, [gone]);
  add('the observer still names the pruned card: nothing happens');
  w.setOverviewPrefs({ filters: { status: 'running' } });
  await env.settle();
  add('a filter that hides every closed session: all pruned, with the "+ N older" card', { drawn: drawn(page) });
});

SCENARIOS['unmount'] = golden => run(golden, closedOpts({ sessions: 4, visibleCount: 10, results: previewApi([]) }), async (page, add) => {
  const { w, doc, env, ids } = page;
  w.openSessionOverview();
  await env.settle();
  const first = closedObserver(page);
  seen(page, ids);
  add('before the preview delay is over', { drawn: drawn(page) });
  w.closeSessionOverview('page');
  await env.tick(1000);
  add('closed before the delay: no call is made', { drawn: drawn(page), cards: doc.querySelectorAll('.ov-card').length });
  w.openSessionOverview();
  await env.settle();
  const second = closedObserver(page);
  add('opened again: a new observer', { sameObserver: first === second, drawn: drawn(page) });
  seen(page, ids);
  await env.tick(60);
  add('asked now', { previews: previews(page) });
  w.closeSessionOverview('page');
  w.closeSessionOverview('page');
  add('closed twice', { drawn: drawn(page) });
});

module.exports = { SCENARIOS, GOLDENS, legacyClosed };
