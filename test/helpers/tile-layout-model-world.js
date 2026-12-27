// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What tile-layout-model.test.js and tile-layout-model-splits.test.js share.

const { legacyScript } = require('../../testing/renderer-classic');
const vm = require('node:vm');

// Objects made inside the vm have its prototypes; compare plain copies.
const plain = (value) => JSON.parse(JSON.stringify(value));

// Constants declared with const are not properties of a vm context: read them with runInContext.
const lib = vm.createContext({});
vm.runInContext(legacyScript('tile-layout-model.js'), lib);
const fn = (name) => vm.runInContext(name, lib);
const constant = (name) => plain(vm.runInContext(name, lib));

const splitTile = (...args) => fn('splitTile')(...args);
const dockBesideCards = (...args) => fn('dockBesideCards')(...args);
const tileIds = (...args) => fn('tileIds')(...args);

const leaf = (id) => ({ session: id });
const CARDS = { cards: true };
const split = (kind, a, b, ratio = 0.5) => ({ split: kind, ratio, a, b });
const WIDE = { x: 0, y: 0, width: 1600, height: 900 };

module.exports = { plain, fn, constant, splitTile, dockBesideCards, tileIds, leaf, CARDS, split, WIDE };
