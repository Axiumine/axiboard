// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// What overview-page.js loads the page from: where each script of the family comes from, the demo's folders and projects, and the svg hash.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { legacyOrClassic } = require('../../classic/pages');

const DESKTOP = path.resolve(__dirname, '../../..');
const LEGACY_DIR = path.join(DESKTOP, 'src/renderer/legacy');
const OVERVIEW_DIR = path.join(DESKTOP, 'src/renderer/views/overview');

/**
 * The scripts of the family (session-view-model.js, a copy from shared,
 * stays a legacy script): each is its legacy file while it exists, else the
 * converted module that stands for it.
 */
const FAMILY = ['session-overview.js', 'session-overview-closed.js', 'session-overview-groups.js', 'session-overview-pan.js', 'session-overview-model.js', 'session-overview-dock.js', 'session-overview-panel.js'];
/** The R17 modules the Overview stands on: always converted. */
const R17 = ['tile-layout-model.js', 'session-split.js', 'tile-view.js', 'grid-view.js'];

/** @param {string} name */
const legacyExists = (name) => fs.existsSync(legacyOrClassic(LEGACY_DIR, name));

/** Where sessions-tab.js (R18b) comes from, when it is asked for. @param {boolean | undefined} wanted @param {object | undefined} converted its LEGACY entry */
function tabSourceOf(wanted, converted) {
  if (!wanted) return null;
  if (legacyExists('sessions-tab.js')) return 'legacy';
  if (converted) return 'converted';
  throw new Error('r18a overview page: no sessions-tab.js (legacy file or LEGACY entry)');
}

/**
 * What is the Overview family now: for each script, where it comes from.
 * @returns {Record<string, 'legacy' | 'converted' | 'typescript'>}
 */
function sourcesOfFamily() {
  const { LEGACY } = require('../../renderer-classic');
  /** @type {Record<string, 'legacy' | 'converted' | 'typescript'>} */
  const out = {};
  for (const name of ['session-view-model.js', ...FAMILY]) {
    const elsewhere = LEGACY[name] ? 'converted' : 'typescript';
    out[name] = legacyExists(name) ? 'legacy' : elsewhere;
  }
  return out;
}

/** Whether the legacy session-overview.js is the script under test (phase A) or gone (phase B). */
const legacyOverview = () => legacyExists('session-overview.js');

/**
 * A TypeScript file of views/overview taken as a classic script, for a script
 * that was moved there but has no LEGACY entry (yet): its top-level
 * declarations stay globals, as they were. Looks for views/overview/<name>.ts
 * and <name without "session-overview-">.ts.
 * @param {string} name
 */
function typescriptScript(name) {
  const base = name.replace(/\.js$/, '');
  const candidates = [base, base.replace(/^session-overview-?/, '') || 'index'].map((n) => path.join(OVERVIEW_DIR, `${n}.ts`));
  const file = candidates.find((f) => fs.existsSync(f));
  if (!file) throw new Error(`r18a overview page: no ${name} (legacy file, LEGACY entry or ${candidates.join(' / ')})`);
  const { transformSync } = require('esbuild');
  return transformSync(fs.readFileSync(file, 'utf8'), { loader: 'ts', target: 'es2022' }).code;
}

/** @param {string} code */
const inline = (code) => `<script>${code.replace(/<\/script/gi, '<\\/script')}</script>`;

/** The sessions' folders, projects and the clock the page runs on. */
const PROJECTS = [
  { id: 'p1', name: 'Alpha app', path: '/demo/alpha' },
  { id: 'p2', name: 'Beta site', path: '/demo/beta' },
];
const FOLDERS = ['/demo/alpha', '/demo/beta', '/demo/alpha/.claude/worktrees/spike', '/demo/gamma'];
/** 2025-12-31T12:00:00Z: a day before the fake clock's start. */
const BASE_TIME = Date.UTC(2025, 11, 31, 12, 0, 0);

/** @typedef {'running' | 'busy' | 'attention' | 'ready' | 'stopped' | 'closed'} SessionState */

/**
 * The default state of session `i`: a mix, so every status shows in a list.
 * @param {number} i
 * @returns {SessionState}
 */
const defaultState = (i) => {
  const /** @type {SessionState[]} */ states = ['running', 'busy', 'running', 'attention', 'stopped', 'ready'];
  return states[i % 6] ?? 'running';
};

/** Hash of the normalized svg, so a drawing that changes shows, without its path data in the golden. @param {typeof import('../index')} golden @param {Element} node */
function svgHash(golden, node) {
  const text = golden.normalizeHtml(node, { whitespace: 'collapse' });
  // nosemgrep: ajinabraham.njsscan.crypto.crypto_node.node_sha1 -- SHA-1 only shortens a drawing for the golden file, so a change shows, and secures nothing
  return crypto.createHash('sha1').update(text).digest('hex').slice(0, 8);
}

module.exports = { FAMILY, R17, legacyExists, tabSourceOf, sourcesOfFamily, legacyOverview, typescriptScript, inline, PROJECTS, FOLDERS, BASE_TIME, defaultState, svgHash };
