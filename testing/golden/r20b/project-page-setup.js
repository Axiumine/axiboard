// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// What project-page.js loads the page from: its markup and scripts, which side is under test, the records and answers it starts with.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { legacyOrClassic } = require('../../classic/pages');

const DESKTOP = path.resolve(__dirname, '../../..');
const LEGACY_DIR = path.join(DESKTOP, 'src/renderer/legacy');

const PAGE = `<!doctype html><html><head><title>Axiboard</title></head><body>
<div id="app-container">
<div id="sidebar">
  <div id="sidebar-tabs"><button class="sidebar-tab" data-tab="projects"></button><button class="sidebar-tab active" data-tab="sessions"></button></div>
  <div id="sidebar-content"></div><div id="projects-content" style="display:none;"></div>
</div>
<div id="main">
  <div id="placeholder"><p>Select a session from the sidebar to begin.</p></div>
  <div id="project-viewer" style="display:none;"></div>
  <div id="jsonl-viewer" style="display:none;"></div>
  <div id="terminal-area">
    <div id="terminal-header" style="display:none;"><span id="terminal-header-id"></span></div>
    <div id="terminals"></div>
  </div>
</div>
</div>
<input id="elsewhere">
SCRIPTS
</body></html>`;

/** The scripts the page keeps real, in the tag order of index.html. */
const REAL = ['session-config.js', 'icons.js', 'utils.js', 'plan-parser.js', 'snooze.js'];

/** @param {string} name */
const legacyExists = (name) => fs.existsSync(legacyOrClassic(LEGACY_DIR, name));

/** See the header. @returns {'legacy' | 'mixed' | 'converted'} */
function mode() {
  if (!legacyExists('projects-view.js')) return 'converted';
  return process.env.R20B_CONVERTED === '1' ? 'mixed' : 'legacy';
}

/** True while legacy projects-view.js is the code under test with no conversion mixed in: the goldens are written then. */
const legacyMode = () => mode() === 'legacy';

/** @param {string} code */
const inline = (code) => `<script>${code.replace(/<\/script/gi, '<\\/script')}</script>`;

/**
 * projects-view.js (from "Main area" to the end) for the mixed mode: every top-level declaration
 * whose name `exists` says is already on window is blanked out (spaces, so the line numbers stay).
 * @param {string} source
 * @param {(name: string) => boolean} exists
 */
function withoutConverted(source, exists) {
  const ts = require('typescript');
  const sf = ts.createSourceFile('projects-view.js', source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS);
  /** @type {Array<[number, number]>} */
  const cuts = [];
  const planStripped = exists('reloadPlanAndRender');
  for (const st of sf.statements) {
    const text = st.getText(sf);
    let drop = false;
    if (ts.isFunctionDeclaration(st) && st.name) drop = exists(st.name.text);
    else if (ts.isVariableStatement(st)) {
      const names = st.declarationList.declarations.flatMap((d) => (ts.isIdentifier(d.name) ? [d.name.text] : []));
      drop = names.length > 0 && names.every(exists);
    } else if (ts.isExpressionStatement(st)) {
      drop = planStripped && /^window\.api\.on(ProjectPlanChanged|ProjectNoteChanged)\?\.\(/.test(text);
    } else if (ts.isIfStatement(st)) {
      drop = exists('syncWorkingHeaderHeight') && /new ResizeObserver/.test(text);
    }
    if (drop) cuts.push([st.getFullStart(), st.getEnd()]);
  }
  let out = '';
  let at = 0;
  for (const [from, to] of cuts) {
    out += source.slice(at, from) + source.slice(from, to).replace(/[^\n]/g, ' ');
    at = to;
  }
  return out + source.slice(at);
}

/** The sessions' base time: the fake clock's start (2026-01-01T00:00:00Z). */
const NOW = Date.UTC(2026, 0, 1);
const iso = (/** @type {number} */ minutesAgo) => new Date(NOW - minutesAgo * 60000).toISOString();

/**
 * A session record.
 * @param {string} id
 * @param {Partial<import('./types').Session>} [more]
 * @returns {import('./types').Session}
 */
function makeSession(id, more = {}) {
  return { sessionId: id, name: `Session ${id}`, projectPath: '/demo/alpha', runtime: 'claude', modified: iso(10), messageCount: 4, ...more };
}

/**
 * A project of the tree.
 * @param {string} id
 * @param {Partial<import('./types').Project>} [more]
 * @returns {import('./types').Project}
 */
function makeProject(id, more = {}) {
  const root = more.root || `/demo/${id}`;
  return {
    id,
    name: `Project ${id}`,
    slug: `project-${id}`,
    root,
    status: 'active',
    hasNote: false,
    sharedBranch: true,
    branchName: '',
    defaultCwd: null,
    icon: null,
    iconUrl: null,
    folders: [],
    tracks: [],
    sessions: [],
    addedFiles: [],
    addedFilesPath: `${root}/added-files`,
    ...more,
  };
}

/** Hash of the normalized svg, so a drawing that changes shows, without its path data in the golden. @param {import('./types').Golden} golden @param {Node} node */
function svgHash(golden, node) {
  const text = golden.normalizeHtml(node, { whitespace: 'collapse' });
  // nosemgrep: ajinabraham.njsscan.crypto.crypto_node.node_sha1 -- SHA-1 only shortens a drawing for the golden file, so a change shows, and secures nothing
  return crypto.createHash('sha1').update(text).digest('hex').slice(0, 8);
}

/** The harnesses getHarnesses answers. */
const HARNESSES = [
  { id: 'claude', label: 'Claude', enabled: true },
  { id: 'codex', label: 'Codex', enabled: true },
  { id: 'opencode', label: 'OpenCode', enabled: false },
];

/** A plan result as get-project-plan gives it. @param {string} root @param {Partial<import('./types').PlanData>} [more] @returns {import('./types').PlanData} */
function planResult(root, more = {}) {
  return {
    ok: true,
    plan: { phases: [], done: 0, total: 0, next: null },
    todos: [],
    links: [],
    trackerPath: `${root}/plan-tracker.md`,
    planPath: `${root}/plan.md`,
    todosPath: `${root}/todos.md`,
    hasPlan: false,
    ...more,
  };
}

module.exports = { PAGE, REAL, legacyExists, mode, legacyMode, inline, withoutConverted, NOW, iso, makeSession, makeProject, svgHash, HARNESSES, planResult, LEGACY_DIR };
