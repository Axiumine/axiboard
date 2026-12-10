// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph dialogs (dialogs.ts, published by island.ts) against
// the goldens captured from the legacy file: every gitGraphShow*Dialog opened,
// driven and submitted (ref-name validation, defaults, errors, the
// confirmations, the keys), the scaffold (gitGraphOpenDialog) and the pure
// helpers. A scenario records the normalized HTML after every step, the focus,
// the window.api calls, the refresh callbacks and how the dialog ended.
// Goldens: testing/golden/r12b/__goldens__/dialogs-*.json.
// Run: npx vitest run src/renderer/views/git-graph/dialogs/dialogs.golden
/// <reference types="node" />
import { afterEach, beforeEach, test } from 'vitest';
import { GIT_GRAPH_DIALOGS_GLOBALS, GIT_GRAPH_DIALOGS_VALUES, installGitGraphDialogs } from '../../../../../testing/page-names/views/git-graph/dialogs/island';
import { GOLDENS, SCENARIOS, golden, helperTable } from './dialogs.scenarios';
import type { Ctx, Dialogs, Scenario, Step } from './dialogs.scenarios';

// What git-graph-dialogs.js exported: its top-level functions and the two consts other files read.
const LEGACY_GLOBALS = [
  'GIT_GRAPH_DIALOG_DEFAULTS', 'gitGraphCheckoutAlwaysAccept', 'gitGraphCheckoutAlwaysAcceptKey', 'gitGraphConfirmDestructive', 'gitGraphDefaultsFor',
  'gitGraphDiffUserDetailsField', 'gitGraphFieldCheckbox', 'gitGraphFieldRemoteList', 'gitGraphFieldSelect', 'gitGraphFieldText', 'gitGraphFieldTextarea',
  'gitGraphGuessIssueRegex', 'gitGraphOpenDialog', 'gitGraphRunDialogAction', 'gitGraphRunDialogActionMulti', 'gitGraphShowAddRemoteDialog',
  'gitGraphShowAddTagDialog', 'gitGraphShowApplyStashDialog', 'gitGraphShowCheckoutCommitDialog', 'gitGraphShowCheckoutRemoteBranchDialog',
  'gitGraphShowCherryPickDialog', 'gitGraphShowCleanUntrackedDialog', 'gitGraphShowCreateBranchDialog', 'gitGraphShowDeleteBranchDialog',
  'gitGraphShowDeleteRemoteBranchDialog', 'gitGraphShowDeleteRemoteDialog', 'gitGraphShowDeleteTagDialog', 'gitGraphShowDropCommitDialog',
  'gitGraphShowDropStashDialog', 'gitGraphShowEditRemoteDialog', 'gitGraphShowFetchIntoLocalBranchDialog', 'gitGraphShowFetchRemoteDialog',
  'gitGraphShowIssueLinkingDialog', 'gitGraphShowMergeDialog', 'gitGraphShowPopStashDialog', 'gitGraphShowPullBranchDialog',
  'gitGraphShowPullRequestConfigDialog', 'gitGraphShowPushBranchDialog', 'gitGraphShowPushTagDialog', 'gitGraphShowRebaseDialog',
  'gitGraphShowRenameBranchDialog', 'gitGraphShowResetFileToRevisionDialog', 'gitGraphShowResetToCommitDialog', 'gitGraphShowResetUncommittedDialog',
  'gitGraphShowRevertDialog', 'gitGraphShowStashCreateBranchDialog', 'gitGraphShowStashPushDialog', 'gitGraphShowTagDetailsDialog',
  'gitGraphShowTrustRepoConfigDialog', 'gitGraphShowUserDetailsDialog', 'gitGraphSubstituteSpaces', 'gitGraphSummarizeTrustFields',
  'gitGraphValidateRefName', 'gitGraphValidateRemoteName',
];

/** The dialogs as the pages reach them: installGitGraphDialogs() publishes them on window under their old names. */
function loadDialogs(): Dialogs {
  installGitGraphDialogs();
  const page = window as unknown as Record<string, unknown>;
  return Object.fromEntries(LEGACY_GLOBALS.map(name => [name, page[name]]));
}

let dialogs: Dialogs;

// keydown listeners the dialogs add on the document: what a scenario leaves behind is removed.
const added: { type: string; listener: EventListenerOrEventListenerObject; options?: boolean | AddEventListenerOptions }[] = [];
const realAdd = document.addEventListener.bind(document);
const realRemove = document.removeEventListener.bind(document);
document.addEventListener = (type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => {
  added.push({ type, listener, options });
  realAdd(type, listener, options);
};
document.removeEventListener = (type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => {
  const at = added.findIndex(a => a.type === type && a.listener === listener);
  if (at >= 0) added.splice(at, 1);
  realRemove(type, listener, options);
};

beforeEach(() => {
  dialogs = dialogs || loadDialogs();
  document.body.innerHTML = '';
});
afterEach(() => {
  for (const a of added.splice(0)) realRemove(a.type, a.listener, a.options);
  document.body.innerHTML = '';
  delete (window as unknown as { api?: unknown }).api;
});

const settle = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
  await new Promise(resolve => setTimeout(resolve, 0));
};

/** A value as the golden keeps it: undefined, functions and maps made visible. */
function plain(value: unknown): unknown {
  if (value === undefined) return '(undefined)';
  if (typeof value === 'function') return '(function)';
  if (value instanceof Map) return { map: [...value.entries()].map(([k, v]) => [plain(k), plain(v)]) };
  if (Array.isArray(value)) return value.map(plain);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)]));
  return value;
}

const html = () => golden.normalizeHtml(document.body, { inner: true, formState: true }) as string;
const focus = () => {
  const el = document.activeElement;
  return el && el !== document.body ? `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}` : null;
};
const query = (selector: string) => {
  const el = document.querySelector(selector);
  if (!el) throw new Error(`scenario: no ${selector}`);
  return el as HTMLInputElement;
};

async function perform(step: Step, release: (() => void)[]) {
  if ('type' in step) { const [selector, text] = step.type; query(selector).value = text; }
  else if ('check' in step) {
    const [selector, checked] = step.check;
    const el = query(selector);
    el.checked = checked;
    el.dispatchEvent(new window.Event('change', { bubbles: true }));
  } else if ('select' in step) {
    const [selector, value] = step.select;
    const el = query(selector);
    el.value = value;
    el.dispatchEvent(new window.Event('change', { bubbles: true }));
  } else if ('click' in step) query(step.click).click();
  else if ('key' in step) {
    const target = step.target ? query(step.target) : (document.activeElement || document.body);
    target.dispatchEvent(new window.KeyboardEvent('keydown', { key: step.key, bubbles: true, cancelable: true, ...step.init }));
  } else if ('confirm' in step) query(`.gg-confirm-dialog ${step.confirm ? '.add-project-add-btn' : '.add-project-cancel-btn'}`).click();
  else if ('release' in step) { for (const fn of release.splice(0)) fn(); }
  await settle();
}

async function run(scenario: Scenario) {
  const calls: unknown[] = [];
  const counts: Record<string, number> = {};
  const log: unknown[] = [];
  const release: (() => void)[] = [];
  let refreshes = 0;
  Reflect.set(window, 'api', {
    runGitGraphAction: async (projectId: string, folderPath: string, actionId: string, params: unknown) => {
      calls.push(plain({ projectId, folderPath, actionId, params }));
      counts[actionId] = (counts[actionId] || 0) + 1;
      const response = scenario.responses?.[actionId];
      if (response === undefined) return { ok: true };
      const value = typeof response === 'function' ? (response as (p: unknown, n: number) => unknown)(params, counts[actionId]) : response;
      if (value instanceof Promise) return value.then(v => new Promise(resolve => { release.push(() => resolve(v)); }));
      return value;
    },
  });
  const ctx: Ctx = {
    log,
    params: (more = {}) => ({ projectId: 'proj-1', folderPath: '/work/repo', refresh: () => { refreshes += 1; }, ...more }),
  };
  (dialogs.gitGraphCheckoutAlwaysAccept as Map<string, boolean>).clear();
  let outcome: unknown = { status: 'pending' };
  const opened = scenario.open(dialogs, ctx);
  if (opened instanceof Promise) opened.then(value => { outcome = { status: 'resolved', value: plain(value) }; }, error => { outcome = { status: 'rejected', error: String(error) }; });
  else outcome = { status: 'returned', keys: opened && typeof opened === 'object' ? Object.keys(opened).sort() : plain(opened) };
  await settle();
  let last = html();
  const steps: unknown[] = [{ step: 'open', html: last, focus: focus(), listeners: added.length }];
  for (const step of scenario.steps || []) {
    await perform(step, release);
    const now = html();
    steps.push({ step: JSON.stringify(step), html: now === last ? '(unchanged)' : now, focus: focus(), listeners: added.length, outcome: plain(outcome) });
    last = now;
  }
  return { steps, calls, refreshes, log: plain(log), outcome: plain(outcome) };
}

for (const [name, scenario] of Object.entries(SCENARIOS)) {
  test(`dialogs ${name}`, { skip: !!golden.missingDeps(), timeout: 30_000 }, async () => {
    golden.matchGolden(`dialogs-${name}`, await run(scenario), { dir: GOLDENS });
  });
}

test('dialogs globals: the island publishes every name the legacy script defined', () => {
  installGitGraphDialogs();
  const page = window as unknown as Record<string, unknown>;
  const published = [...Object.keys(GIT_GRAPH_DIALOGS_GLOBALS), ...Object.keys(GIT_GRAPH_DIALOGS_VALUES)].sort();
  if (JSON.stringify(published) !== JSON.stringify([...LEGACY_GLOBALS].sort())) throw new Error(`published names differ: ${published.join(' ')}`);
  for (const name of LEGACY_GLOBALS) if (page[name] === undefined) throw new Error(`window.${name} is not published`);
});

test('dialogs helpers: input to output tables', async () => {
  window.api = undefined as never;
  golden.matchGolden('dialogs-helpers', plain(helperTable(dialogs)), { dir: GOLDENS });
});
