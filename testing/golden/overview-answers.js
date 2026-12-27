// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's Overview on the golden pages (r20b, r22a): one widget, the page's own track cards, with what main answers for
// it. The other widgets, the grid and its editing have their tests under src/renderer/views/overview.
'use strict';

/** @typedef {{ archived?: number }} SessionRow */
/** @typedef {{ id: string, sessions?: SessionRow[], tracks?: { sessions?: SessionRow[] }[] }} ProjectRow */

const saved = { layout: { version: 1, items: [{ id: 'tracks', x: 0, y: 0, w: 12, h: 10 }] }, revision: 1 };

/** The counts of the Tracks widget (the `tree` source), as main reads them of a project. @param {number} now @param {ProjectRow | undefined} project */
function treeAnswer(now, project) {
  const tracks = project?.tracks ?? [];
  const sessions = [project, ...tracks].flatMap((holder) => holder?.sessions ?? []);
  const archived = sessions.filter((session) => session.archived).length;
  return {
    state: 'ready',
    readAt: now,
    value: { total: sessions.length - archived, archived, tracks: tracks.length, recent: [], squads: [], squadsTotal: 0, membersTotal: 0 },
  };
}

/** What the preload answers of the Overview. @param {number} now @param {(id: string) => ProjectRow | undefined} projectOf */
function overviewResults(now, projectOf) {
  return {
    getOverviewLayout: () => Promise.resolve({ ...saved, own: false, common: saved }),
    readOverviewSource: (/** @type {string} */ id, /** @type {string} */ name) => Promise.resolve(name === 'tree' ? treeAnswer(now, projectOf(id)) : { state: 'off', text: `No ${name}` }),
  };
}

/** @typedef {(entries: { target: Element, isIntersecting: boolean }[]) => void} Seen */

/**
 * The page as the Overview needs it. Every widget is in sight, as one asks for what it shows once it is. React's scheduler
 * takes setImmediate when the page has one: Node's keeps its tasks out of the fake clock, so what the widgets draw as their
 * answers come is there once a step settles.
 * @param {object} w The page's window.
 */
function showOverview(w) {
  Object.assign(w, {
    IntersectionObserver: class {
      /** @type {Seen} */ seen = () => {};
      /** @param {Seen} callback */
      constructor(callback) {
        this.seen = callback;
      }
      /** @param {Element} target */
      observe(target) {
        queueMicrotask(() => {
          this.seen([{ target, isIntersecting: true }]);
        });
      }
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    },
    setImmediate: (/** @type {(...given: unknown[]) => void} */ fn, /** @type {unknown[]} */ ...args) => setImmediate(fn, ...args),
  });
}

module.exports = { overviewResults, showOverview };
