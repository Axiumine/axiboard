// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview model loaded in a vm, and the sessions its tests give it (test/session-overview-model*.test.js).
const srcPaths = require('../../testing/paths');
const { legacyScript } = require('../../testing/renderer-classic');
const fs = require('node:fs');
const vm = require('node:vm');

const read = (name) => fs.readFileSync(srcPaths.file(`public/${name}`), 'utf8');

// Objects made inside the vm have its prototypes; compare plain copies.
const plain = (value) => JSON.parse(JSON.stringify(value));

// Constants declared with const are not properties of a vm context: read them with runInContext.
const lib = vm.createContext({});
vm.runInContext(read('session-view-model.js'), lib);
vm.runInContext(legacyScript('session-list.js'), lib);

// The model is TypeScript now (R18a): the classic script that stands for the deleted one.
vm.runInContext(legacyScript('session-overview-model.js'), lib);
const constant = (name) => plain(vm.runInContext(name, lib));
const fn = (name) => vm.runInContext(name, lib);

const NOW = new Date(2026, 5, 15, 10, 0).getTime();
const day = 86400000;
const ago = (days) => NOW - days * day;

// A session whose last activity was `days` ago; the model reads it through ctx.timeOf.
const s = (id, extra = {}) => ({ sessionId: id, modified: new Date(ago(extra.days ?? 1)).toISOString(), projectPath: '/Users/demo/app', ...extra });
const labelOf = (p) => p.split('/').filter(Boolean).slice(-1)[0];

const ctxFor = (extra = {}) => ({
  isOpen: () => true,
  isRunning: () => false,
  needsInput: () => false,
  isBusy: () => false,
  isResponseReady: () => false,
  timeOf: (x) => Date.parse(x.modified),
  folderOf: (x) => ({ key: x.projectPath, label: labelOf(x.projectPath) }),
  projectOf: (x) => x.project || null,
  searchIds: null,
  leftOut: new Set(),
  excludeIds: new Set(),
  previousOrder: new Map(),
  resort: false,
  expanded: new Set(),
  visibleCount: 10,
  maxAgeDays: 30,
  now: NOW,
  ...extra,
});

const prefsWith = (extra = {}) => {
  const base = plain(constant('OVERVIEW_DEFAULTS'));
  return { ...base, ...extra, filters: { ...base.filters, ...extra.filters }, sort: { ...base.sort, ...extra.sort }, group: { ...base.group, ...extra.group }, layout: { ...base.layout, ...extra.layout }, search: { ...base.search, ...extra.search } };
};
const build = (sessions, prefsExtra, ctxExtra) => plain(fn('buildOverview')(sessions, prefsWith(prefsExtra), ctxFor(ctxExtra)));
const cardIds = (group) => group.cards.map((c) => c.id);
const allIds = (result) => result.groups.flatMap(cardIds);

module.exports = { plain, lib, constant, fn, NOW, ago, s, prefsWith, build, cardIds, allIds };
