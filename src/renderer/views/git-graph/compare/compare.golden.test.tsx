// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph Compare (compare.ts): its pure
// helpers, the buttons, the table and title builders, the comparison view drawn
// into a host (loading, table, diffs, errors, the Tree/List toggle, folding,
// picking a file), the popup and every window.api call. The legacy outputs are
// the goldens in testing/golden/r12b/__goldens__/compare-*.json: the TS module
// must give them again, input for input.
// Run: npx vitest run src/renderer/views/git-graph/compare
/// <reference types="node" />
process.env.TZ = 'UTC';

import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import path from 'node:path';
import { createRequire } from 'node:module';
import { escapeAttr, escapeHtml } from '../../../ui/utils';
import * as compare from './compare';
// The HTML builders of the components (the History draws them as live React roots now).
import * as markup from '../../../../../testing/git-graph/compare-markup';
import { pageDeps } from '../page-deps';
import { GIT_GRAPH_COMPARE_GLOBALS, GIT_GRAPH_COMPARE_VALUES, installGitGraphCompare } from '../../../../../testing/page-names/views/git-graph/compare/island';
import { byId, first, must } from '../../../../../testing/must';
import { answerWith, callable, golden, invoke, isPromise } from '../../../../../testing/git-graph/kit';
import { wireGitGraph } from '../../../app/wire/git-graph';
import { wireProjectPage } from '../../../app/wire/project-page';
import { wireShell } from '../../../app/wire/shell';

wireProjectPage();
wireShell();

wireGitGraph();

const require = createRequire(import.meta.url);

const GOLDENS = path.join(import.meta.dirname, '../../../../../testing/golden/r12b/__goldens__');
type Fn = (...args: unknown[]) => unknown;
type Target = Record<keyof typeof compare, Fn>;
const html = callable(markup);
/** A builder of markup.tsx, by name: its HTML. */
const markupOf = (name: string, ...args: unknown[]): string => String(invoke(html, name, ...args));

// --- Stand-ins for what other files give the page (the same for every run) ---

type Change = { path: string; [key: string]: unknown };
interface TreeNode {
  kind: 'folder' | 'file';
  name: string;
  children?: TreeNode[];
  change?: Change;
}

function buildGitChangeTree(changes: Change[]): TreeNode[] {
  const root: TreeNode[] = [];
  for (const change of changes) {
    const parts = change.path.split('/');
    let level = root;
    for (const part of parts.slice(0, -1)) {
      let folder = level.find((n) => n.kind === 'folder' && n.name === part);
      if (!folder) {
        folder = { kind: 'folder', name: part, children: [] };
        level.push(folder);
      }
      level = must(folder.children);
    }
    level.push({ kind: 'file', name: must(parts.at(-1), 'name of the file'), change });
  }
  // Folders before files, as the real builder sorts each level.
  const byKindThenName = (a: TreeNode, b: TreeNode): number => {
    if (a.kind === b.kind) return a.name.localeCompare(b.name);
    return a.kind === 'folder' ? -1 : 1;
  };
  const sort = (nodes: TreeNode[]): TreeNode[] => {
    nodes.sort(byKindThenName);
    for (const node of nodes) if (node.children) sort(node.children);
    return nodes;
  };
  return sort(root);
}

function gitTreeRows(tree: TreeNode[], collapsed: Set<string>, prefix: string, depth = 0): unknown[] {
  const rows: unknown[] = [];
  for (const node of tree) {
    const key = prefix ? `${prefix}/${node.name}` : node.name;
    if (node.kind === 'folder') {
      rows.push({ kind: 'folder', depth, name: node.name, key, count: 2, collapsed: collapsed.has(key) });
      if (!collapsed.has(key)) rows.push(...gitTreeRows(must(node.children), collapsed, key, depth + 1));
    } else rows.push({ kind: 'file', depth, name: node.name, key, change: node.change });
  }
  return rows;
}

let calls: unknown[][] = [];
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value === undefined ? null : value)) as T;
const flush = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};
const norm = (node: Node | null) => (node ? golden.normalizeHtml(node, { inner: true }) : null);
const normHtml = (html: string) => (html ? golden.normalizeHtml(html) : '');

const GLOBALS: Record<string, unknown> = {
  escapeHtml,
  escapeAttr,
  gitGraphIcon: (name: string, size: number) => `<i class="ic ic-${name}" data-size="${size}"></i>`,
  gitGraphFileStatusGlyph: (status: string) => (({ added: 'A', modified: 'M', deleted: 'D', renamed: 'R' }) as Record<string, string>)[status] || '?',
  gitGraphDiffStatHtml: (file: { insertions?: number; deletions?: number }) => `<span class="stat">+${file.insertions || 0} -${file.deletions || 0}</span>`,
  buildGitChangeTree,
  gitTreeRows,
  createUnifiedMergeViewer: (host: HTMLElement, oldText: string, newText: string, { filename: file, ...options }: { filename: string }) => {
    calls.push(['createUnifiedMergeViewer', oldText, newText, file, options]);
    host.textContent = `${file}: ${oldText.length} -> ${newText.length}`;
  },
};

function setGlobals(omit: readonly string[] = []) {
  for (const [name, value] of Object.entries(GLOBALS)) {
    if (omit.includes(name)) Reflect.deleteProperty(window, name);
    else Reflect.set(window, name, value);
  }
  Reflect.deleteProperty(window, 'gitGraphPlainHash');
}

/** `answers`: what each method of window.api answers, a value or a function of its arguments that gives one. */
function installApi(answers: Record<string, unknown>) {
  const api: Record<string, unknown> = {};
  for (const [name, answer] of Object.entries(answers)) {
    api[name] = (...args: unknown[]) => {
      calls.push([name, ...clone(args)]);
      const value = answerWith(answer, args);
      return isPromise(value) ? value : Promise.resolve(clone(value));
    };
  }
  Reflect.set(window, 'api', api);
}

// --- Fixtures ---

const ROWS = [
  { hash: '#uncommitted', kind: 'uncommitted' },
  { hash: 'c3', shortHash: 'c3c3c3c', kind: 'commit', subject: 'Add <cart> page' },
  { hash: 's0', shortHash: 's0s0s0s', kind: 'stash', stashIndex: 0, subject: 'WIP on shop' },
  { hash: 'b2', shortHash: 'b2b2b2b', kind: 'commit', subject: 'Fix "totals" & tax' },
  { hash: 'a1', shortHash: 'a1a1a1a', kind: 'commit' },
];
const KEYED = [
  { hash: 'r1:#uncommitted', kind: 'uncommitted' },
  { hash: 'r1:b2', shortHash: 'b2b2b2b', kind: 'commit', subject: 'Second' },
  { hash: 'r0:a1', shortHash: 'a1a1a1a', kind: 'commit', subject: 'First' },
];
const SPEC3 = { projectId: 'p1', repoPath: '/work/shop', hashes: ['a1', 'b2', 'c3'], labels: ['a1a1a1a', 'b2b2b2b', 'c3c3c3c'], subjects: ['First', 'Fix <b>', 'Add cart'] };
const STEP_FILES = [
  [
    { path: 'src/cart/cart.ts', status: 'modified', insertions: 5, deletions: 1 },
    { path: 'README.md', status: 'added', insertions: 3, deletions: 0 },
  ],
  [
    { path: 'src/cart/cart.ts', status: 'modified', insertions: 1, deletions: 1 },
    { path: 'src/cart/price.ts', oldPath: 'src/cart/amount.ts', status: 'renamed', insertions: 0, deletions: 0 },
    { path: 'docs/<guide>.md', status: 'deleted', insertions: 0, deletions: 9 },
  ],
];

describe('Git Graph Compare goldens', () => {
  let target: Target;

  beforeAll(() => {
    setGlobals();
    target = callable(compare);
    // The comparison asks the page through page-deps.ts: the scenario's window is the page. What a scenario omits (setGlobals's `omit`) is
    // what the legacy code did without: the files as a flat list, no icons, the status's first letter, no stats, the hash as it is.
    const { bindPageDeps, pageLacking } = require('../../../../../testing/page-deps.js') as {
      bindPageDeps(deps: object, source?: () => unknown): () => void;
      pageLacking(holder: () => unknown, fallbacks: Record<string, unknown>): () => unknown;
    };
    bindPageDeps(
      pageDeps,
      pageLacking(() => window, {
        buildGitChangeTree: (rows: unknown) => rows,
        gitTreeRows: (rows: { path: string }[]) => rows.map((row) => ({ kind: 'file', depth: 0, name: row.path, change: row })),
        gitGraphIcon: () => '',
        gitGraphFileStatusGlyph: (status?: string) => (status || '').charAt(0).toUpperCase(),
        gitGraphDiffStatHtml: () => '',
        gitGraphPlainHash: (hash: string) => hash,
      }),
    );
  });
  afterAll(() => {
    for (const name of [...Object.keys(GLOBALS), 'api', 'gitGraphPlainHash']) Reflect.deleteProperty(window, name);
    document.body.innerHTML = '';
  });

  test('the island publishes every global of git-graph-compare.js, and the constants', () => {
    installGitGraphCompare();
    for (const name of GIT_GRAPH_COMPARE_GLOBALS) {
      expect(typeof Reflect.get(window, name), name).toBe('function');
    }
    for (const name of GIT_GRAPH_COMPARE_VALUES) expect(Reflect.get(window, name), name).toBe(Reflect.get(compare, name));
    expect(Reflect.get(window, 'GG_COMPARE_MAX')).toBe(4);
    for (const name of [...GIT_GRAPH_COMPARE_GLOBALS, ...GIT_GRAPH_COMPARE_VALUES]) Reflect.deleteProperty(window, name);
  });

  const skip = !!golden.missingDeps();
  const t = (name: string, run: (target: Target) => unknown) =>
    test.skipIf(skip)(name, async () => {
      calls = [];
      document.body.innerHTML = '';
      setGlobals();
      installApi({});
      const value = clone(await run(target));
      golden.matchGolden(`compare-${name}`, value, { dir: GOLDENS });
      expect(value).toBeTruthy();
    });

  t('helpers-order-steps-matrix', (m) => {
    const order = (rows: unknown, hashes: unknown) => m.gitGraphCompareOrder(rows, hashes);
    const steps = compare.gitGraphCompareSteps(['a1', 'b2', 'c3', '#uncommitted']);
    return {
      order: [order(ROWS, ['c3', '#uncommitted', 'a1', 'gone', 'b2', 'a1']), order(ROWS, new Set(['b2'])), order([], ['a1']), order(null, null), order(ROWS, undefined)],
      steps: [steps, m.gitGraphCompareSteps(['a1']), m.gitGraphCompareSteps(null), m.gitGraphCompareSteps([])],
      stepArgs: steps.map((step) => m.gitGraphCompareStepArgs(step)),
      matrix: [m.gitGraphCompareMatrix(STEP_FILES), m.gitGraphCompareMatrix([]), m.gitGraphCompareMatrix(null), m.gitGraphCompareMatrix([null, [{ path: 'x' }]])],
    };
  });

  t('helpers-select-all-labels', (m) => {
    const state = (over: object) => ({ rows: ROWS, findOpen: false, findQuery: '', findMatches: [], ...over });
    Reflect.set(window, 'gitGraphPlainHash', (key: string) => key.replace(/^r\d+:/, ''));
    const keyed = {
      order: m.gitGraphCompareOrder(KEYED, ['r1:b2', 'r0:a1', 'r1:#uncommitted']),
      plain: ['r1:b2', 'plain', '#uncommitted'].map((h) => m.gitGraphCmpPlain(h)),
      spec: m.gitGraphCompareSpecFor('p', '/code/web', KEYED, ['r0:a1', 'r1:b2', 'r1:#uncommitted']),
      labels: ['r0:a1', 'r1:#uncommitted'].map((h) => m.gitGraphCompareLabel(KEYED, h)),
    };
    Reflect.deleteProperty(window, 'gitGraphPlainHash');
    return {
      selectAll: [
        m.gitGraphSelectAllHashes(state({})),
        m.gitGraphSelectAllHashes(state({ findOpen: true, findQuery: 'fix', findMatches: [1, 3] })),
        m.gitGraphSelectAllHashes(state({ findOpen: true, findQuery: 'zzz', findMatches: [] })),
        m.gitGraphSelectAllHashes(state({ findOpen: true, findQuery: 'q', findMatches: [1, 99] })),
        m.gitGraphSelectAllHashes({}),
      ],
      labels: ['a1', 's0', '#uncommitted', '0123456789abcdef', 'c3'].map((h) => m.gitGraphCompareLabel(ROWS, h)),
      labelNoRows: [m.gitGraphCompareLabel(null, 'abcdef0123456789'), m.gitGraphCompareLabel(undefined, '#uncommitted')],
      stashNoIndex: m.gitGraphCompareLabel([{ hash: 'x', kind: 'stash', shortHash: 'xxxxxxx' }], 'x'),
      subjects: ['a1', 'c3', '#uncommitted', 'zz'].map((h) => m.gitGraphCompareSubject(ROWS, h)),
      spec: m.gitGraphCompareSpecFor('p', '/repo', ROWS, ['a1', 'c3', '#uncommitted']),
      keyed,
    };
  });

  t('buttons', () => ({
    counts: [0, 1, 2, 3, 4, 5, 9].map((n) => normHtml(markupOf('gitGraphCompareButtonsHtml', n))),
    mixed: [1, 2, 5].map((n) => normHtml(markupOf('gitGraphCompareButtonsHtml', n, { mixed: true }))),
    max: compare.GG_COMPARE_MAX,
    noIcons: (() => {
      setGlobals(['gitGraphIcon']);
      return normHtml(markupOf('gitGraphCompareButtonsHtml', 2));
    })(),
  }));

  t('table-and-title', (m) => {
    const steps = compare.gitGraphCompareSteps(SPEC3.hashes);
    const matrix = compare.gitGraphCompareMatrix(STEP_FILES);
    const table = (display: unknown, selected: unknown, spec: unknown = SPEC3, mat: unknown = matrix) => normHtml(markupOf('gitGraphCompareTableHtml', spec, { steps, matrix: mat }, selected, display));
    const out = {
      tree: table({}, 'src/cart/cart.ts'),
      treeSelectedNone: table(undefined, null),
      treeFolded: table({ fileView: 'tree', collapsed: new Set(['src']) }, null),
      treeFoldedDeep: table({ fileView: 'tree', collapsed: new Set(['src/cart']) }, 'README.md'),
      list: table({ fileView: 'list' }, 'README.md'),
      noLabels: table({ fileView: 'list' }, null, { hashes: ['a1', 'b2', 'c3'], subjects: [] }),
      empty: normHtml(markupOf('gitGraphCompareTableHtml', SPEC3, { steps, matrix: [] }, null, {})),
      title: normHtml(markupOf('gitGraphCompareTitleHtml', SPEC3)),
      titleNoSubjects: normHtml(markupOf('gitGraphCompareTitleHtml', { hashes: ['a1', 'b2'], labels: ['A', 'B'] })),
      titleEmpty: html.gitGraphCompareTitleHtml({}),
      rowsTree: m.gitGraphCompareDisplayRows(matrix, 'tree', undefined),
      rowsList: m.gitGraphCompareDisplayRows(matrix, 'list', new Set()),
      rowsFolded: m.gitGraphCompareDisplayRows(matrix, 'tree', new Set(['docs'])),
      firstTree: m.gitGraphCompareFirstPath(matrix, { fileView: 'tree' }),
      firstList: m.gitGraphCompareFirstPath(matrix, { fileView: 'list' }),
      firstDefault: m.gitGraphCompareFirstPath(matrix, {}),
      firstEmpty: m.gitGraphCompareFirstPath([], {}),
      stepLabel: m.gitGraphCompareStepLabel(SPEC3, { from: 'a1', to: 'zz' }),
      stepTitle: m.gitGraphCompareStepTitle(SPEC3, { from: 'a1', to: 'b2' }),
      name: [m.gitGraphCompareName(SPEC3, 'b2'), m.gitGraphCompareName({ hashes: ['q'] }, 'q'), m.gitGraphCompareName({ hashes: [] }, '#uncommitted')],
      status: ['added', 'modified', undefined, 'weird<'].map((status) => normHtml(markupOf('gitGraphCompareStatusHtml', { status, insertions: 1, deletions: 2 }))),
    };
    // Without the tree builder the table is a flat list; without the icon and stat helpers it has no glyph markup.
    setGlobals(['buildGitChangeTree', 'gitTreeRows', 'gitGraphFileStatusGlyph', 'gitGraphDiffStatHtml', 'gitGraphIcon']);
    return {
      ...out,
      bare: {
        table: table({}, 'README.md'),
        rows: m.gitGraphCompareDisplayRows(matrix, 'tree', new Set()),
        status: normHtml(markupOf('gitGraphCompareStatusHtml', { status: 'added' })),
        statusNone: normHtml(markupOf('gitGraphCompareStatusHtml', {})),
      },
    };
  });

  t('calls-and-file-diff', async (m) => {
    const out: Record<string, unknown> = {};
    Reflect.deleteProperty(window, 'api');
    out.noApi = await m.gitGraphCompareCall('getX', 1);
    installApi({ other: 1 });
    out.noFn = await m.gitGraphCompareCall('getX', 1);
    installApi({
      boom: () => Promise.reject(new Error('nope')),
      plain: () => {
        throw new Error('sync');
      },
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- the case under test: a rejection that is no Error, which the comparison shows as it is
      text: () => Promise.reject('just text'),
      ok: { ok: true },
    });
    out.rejects = await m.gitGraphCompareCall('boom');
    out.rejectsText = await m.gitGraphCompareCall('text');
    out.ok = await m.gitGraphCompareCall('ok', 'a', null, 2);
    out.key = m.gitGraphCompareKey(SPEC3);
    calls = [];
    installApi({
      getGitGraphFileDiffBetween: { ok: true, oldContent: '', newContent: 'new\n' },
      getGitGraphFileAtRevision: { ok: true, content: 'old\n' },
    });
    const spec = { projectId: 'p', repoPath: '/repo' };
    out.renamed = await m.gitGraphCompareFileDiff(spec, { fromRev: 'a1', toRev: 'b2', path: 'b.txt', oldPath: 'a.txt' });
    out.sameName = await m.gitGraphCompareFileDiff(spec, { fromRev: 'a1', toRev: null, path: 'c.txt', oldPath: 'c.txt' });
    out.noOld = await m.gitGraphCompareFileDiff(spec, { fromRev: 'a1', toRev: null, path: 'c.txt', oldPath: null });
    installApi({
      getGitGraphFileDiffBetween: { ok: false, error: 'bad diff' },
      getGitGraphFileAtRevision: { ok: true, content: 'old\n' },
    });
    out.diffFails = await m.gitGraphCompareFileDiff(spec, { fromRev: 'a1', toRev: 'b2', path: 'b.txt', oldPath: 'a.txt' });
    installApi({
      getGitGraphFileDiffBetween: { ok: true, newContent: 'n' },
      getGitGraphFileAtRevision: { ok: false },
    });
    out.oldFails = await m.gitGraphCompareFileDiff(spec, { fromRev: 'a1', toRev: 'b2', path: 'b.txt', oldPath: 'a.txt' });
    installApi({ getGitGraphFileDiffBetween: { ok: true }, getGitGraphFileAtRevision: { ok: true } });
    out.oldEmpty = await m.gitGraphCompareFileDiff(spec, { fromRev: 'a1', toRev: 'b2', path: 'b.txt', oldPath: 'a.txt' });
    out.calls = calls;
    return out;
  });

  /** One comparison drawn into a host: the HTML after each step and the calls. */
  const drive = async (m: Target, spec: typeof SPEC3, answers: Record<string, unknown>, { steps, opts = {} }: { steps: string[]; opts?: Record<string, unknown> }) => {
    // The path is the fifth argument of the diff.
    installApi({ getGitGraphFileDiffBetween: (...args: unknown[]) => ({ ok: true, oldContent: `old ${String(args[4])}`, newContent: `new ${String(args[4])}` }), getGitGraphFileAtRevision: { ok: true, content: 'was' }, ...answers });
    const host = document.createElement('div');
    host.id = 'host';
    document.body.appendChild(host);
    const log: Record<string, unknown>[] = [];
    const grab = (label: string) => {
      log.push({ step: label, html: norm(host), calls: clone(calls) });
      calls = [];
    };
    const closed: string[] = [];
    const view = compare.gitGraphRenderCompareView(host, spec, {
      ...opts,
      ...(opts.noClose ? {} : { onClose: () => closed.push('close') }),
      ...(opts.noWindow ? {} : { onOpenWindow: () => closed.push('window') }),
    });
    grab('drawn');
    await flush();
    grab('loaded');
    for (const step of steps) {
      const el = host.querySelector<HTMLElement>(step);
      if (!el) {
        log.push({ step: `${step} missing` });
        continue;
      }
      el.click();
      await flush();
      grab(step);
    }
    return { log, closed, view: { fileView: view.fileView, selectedPath: view.selectedPath, collapsed: [...view.collapsed], error: view.error, loaded: !!view.stepFiles } };
  };

  const detail = (files: unknown[][]) => {
    let i = 0;
    return () => ({ ok: true, files: files[i++ % files.length] });
  };

  t('view-popup-flow', (m) =>
    drive(
      m,
      { ...SPEC3, projectId: 'pv1' },
      { getGitGraphCompareDetail: detail(STEP_FILES) },
      { steps: ['.gg-cmp-row[data-path="README.md"]', '.gg-cmp-folder[data-folder-key="src"]', '[data-cmp-view="list"]', '[data-cmp-view="list"]', '.gg-cmp-row[data-path="src/cart/price.ts"]', '[data-cmp-view="tree"]', '#gg-cmp-close', '#gg-cmp-window'], opts: { fresh: true } },
    ),
  );

  t('view-window-flow', (m) => drive(m, { ...SPEC3, projectId: 'pv2' }, { getGitGraphCompareDetail: detail(STEP_FILES) }, { steps: ['[data-cmp-view="list"]', '.gg-cmp-row[data-path="src/cart/price.ts"]', '#gg-cmp-window', '#gg-cmp-close'], opts: { noClose: true } }));

  t('view-two-commits', (m) => drive(m, { projectId: 'pv3', repoPath: '/r', hashes: ['a1', '#uncommitted'], labels: ['a1a1a1a', 'Uncommitted'], subjects: ['', 'Uncommitted Changes'] }, { getGitGraphCompareDetail: detail([must(STEP_FILES[0])]) }, { steps: ['.gg-cmp-row'] }));

  t('view-error', (m) => drive(m, { ...SPEC3, projectId: 'pv4' }, { getGitGraphCompareDetail: (_p: unknown, _r: unknown, from: unknown) => (from === 'b2' ? { ok: false, error: 'bad <rev>' } : { ok: true, files: [] }) }, { steps: [] }));

  t('view-error-default-and-retry', async (m) => {
    const spec = { ...SPEC3, projectId: 'pv5' };
    const first = await drive(m, spec, { getGitGraphCompareDetail: { ok: false } }, { steps: [] });
    document.body.innerHTML = '';
    const second = await drive(m, spec, { getGitGraphCompareDetail: { ok: true, files: [] } }, { steps: [] });
    document.body.innerHTML = '';
    const third = await drive(m, spec, { getGitGraphCompareDetail: { ok: true, files: [] } }, { steps: [] });
    return { first, second, third };
  });

  t('view-no-api-method', (m) => drive(m, { ...SPEC3, projectId: 'pv6' }, { getGitGraphCompareDetail: () => Promise.reject(new Error('ipc down')) }, { steps: [] }));

  t('view-diffs-states', (m) =>
    drive(
      m,
      { ...SPEC3, projectId: 'pv8' },
      {
        getGitGraphCompareDetail: detail(STEP_FILES),
        getGitGraphFileDiffBetween: (_p: unknown, _r: unknown, from: unknown) => (from === 'a1' ? { ok: false, error: 'diff <failed>' } : { ok: true, oldContent: 'x', newContent: 'xy' }),
      },
      { steps: ['.gg-cmp-row[data-path="src/cart/price.ts"]', '.gg-cmp-row[data-path="docs/<guide>.md"]'] },
    ),
  );

  t('view-again-keeps-view', async (m) => {
    const spec = { ...SPEC3, projectId: 'pv9' };
    const first = await drive(m, spec, { getGitGraphCompareDetail: detail(STEP_FILES) }, { steps: ['[data-cmp-view="list"]', '.gg-cmp-row[data-path="README.md"]'] });
    document.body.innerHTML = '';
    // Drawn again (the window): it keeps the list view and the file; opened again (fresh): back to the tree.
    const again = await drive(m, spec, { getGitGraphCompareDetail: detail(STEP_FILES) }, { steps: [] });
    document.body.innerHTML = '';
    const fresh = await drive(m, spec, { getGitGraphCompareDetail: detail(STEP_FILES) }, { steps: [], opts: { fresh: true } });
    return { first, again, fresh };
  });

  t('view-disconnected-host', async (m) => {
    installApi({ getGitGraphCompareDetail: detail(STEP_FILES) });
    const host = document.createElement('div');
    document.body.appendChild(host);
    m.gitGraphRenderCompareView(host, { ...SPEC3, projectId: 'pv10' }, {});
    host.remove();
    await flush();
    return { html: norm(host), calls };
  });

  t('popup', async (m) => {
    installApi({ getGitGraphCompareDetail: detail(STEP_FILES), openGitCompareWindow: { ok: true }, getGitGraphFileDiffBetween: { ok: true, oldContent: '', newContent: 'n' } });
    const log: Record<string, unknown>[] = [];
    const snap = (label: string) => log.push({ label, html: norm(document.body), calls: clone(calls) });
    const spec = { ...SPEC3, projectId: 'pp1' };
    m.gitGraphShowComparePopup(spec);
    snap('opened');
    await flush();
    snap('loaded');
    // Another popup replaces the first.
    m.gitGraphShowComparePopup({ ...spec, projectId: 'pp2' });
    log.push({ label: 'overlays', count: document.querySelectorAll('#gg-cmp-overlay').length });
    await flush();
    const esc = (key: string, cancelable = true) => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable });
      document.dispatchEvent(event);
      return { key, prevented: event.defaultPrevented, open: !!document.getElementById('gg-cmp-overlay') };
    };
    log.push(esc('a'));
    // The History's own detail view open: Escape is left to it.
    const diffHost = document.createElement('div');
    diffHost.id = 'gg-diff-host';
    document.body.appendChild(diffHost);
    log.push(esc('Escape'));
    diffHost.remove();
    log.push(esc('Escape'));
    log.push(esc('Escape'));
    // A press on the panel does not close; one beside it does.
    m.gitGraphShowComparePopup({ ...spec, projectId: 'pp3' });
    await flush();
    first(document, '.gg-cmp-popup').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    log.push({ label: 'press on panel', open: !!document.getElementById('gg-cmp-overlay') });
    byId('gg-cmp-overlay').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    log.push({ label: 'press beside', open: !!document.getElementById('gg-cmp-overlay') });
    // The × and the window button.
    m.gitGraphShowComparePopup({ ...spec, projectId: 'pp4' });
    await flush();
    calls = [];
    byId('gg-cmp-window').click();
    log.push({ label: 'window button', open: !!document.getElementById('gg-cmp-overlay'), calls: clone(calls) });
    m.gitGraphShowComparePopup({ ...spec, projectId: 'pp5' });
    await flush();
    byId('gg-cmp-close').click();
    log.push({ label: 'close button', open: !!document.getElementById('gg-cmp-overlay') });
    m.gitGraphCloseComparePopup();
    log.push({ label: 'closed twice', body: norm(document.body) });
    return log;
  });
});
