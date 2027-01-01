// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Settings page (settings-panel.js with settings-search.js,
// editor-settings.js, licenses-dialog.js, prompt-improver-settings.js and
// project-knowledge-settings.js, in index.html) against its React rewrite: the
// same canned window.api gives the same page, notes, dialogs, saved state,
// theme/accent/font events and api calls, at open and after each change.
// Goldens: testing/golden/r5/__goldens__/settings-*.json, captured from the
// legacy page before it was deleted (git history has the capture).
// Run: npx vitest run src/renderer/views/settings/settings.golden.test.tsx
/// <reference types="node" />
process.env.TZ = 'UTC';

import { test, vi } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
// The Settings end with the donation box: buildDonateBox is the React one now (views/donate).
import { buildDonateBox } from '../donate/island';
import { golden } from '../../../../testing/golden-api';
import { must } from '../../../../testing/must';

// The page of these goldens has none of the main window's views: the Settings'
// calls into them (imports now, page globals the page lacked before) do nothing here.
vi.mock('../project-page/routing', async (orig) => ({ ...(await orig<object>()), hideProjectChrome: () => {} }));
vi.mock('../overview/overview', async (orig) => ({ ...(await orig<object>()), reopenCoveredOverview: () => false }));
vi.mock('../../app/shell/projects', async (orig) => ({ ...(await orig<object>()), loadProjects: async () => {} }));
// Every step keeps the whole page: the long list of the Shortcuts tab has tests of its own (ShortcutsSection.test.tsx).
vi.mock('./ShortcutsSection', () => ({ ShortcutsSection: () => null }));
vi.mock('../knowledge/agents', async (orig) => ({ ...(await orig<object>()), knInstallAgents: async () => {} }));

const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r5/__goldens__');
const missing = golden.missingDeps();
// Skipped, with the reason in the title, while jsdom or React are missing.
const skip = !!missing;
const TIMEOUT = 60_000;
const NOW = Date.UTC(2026, 0, 1, 15, 30);
const PROJECT = '/home/user/demo-shop';

const ok = (value: unknown) => () => Promise.resolve(value);

/** The legacy helpers the page has before the Settings scripts (theme, model, donation box). */
export const HELPERS = ['theme-boot.js', 'icons.js', 'session-config.js', 'utils.js', 'settings-choices.js', 'settings-work.js', 'settings-voice.js', 'settings-model.js', 'prompt-improver-model.js', 'donate.js'];

/** window.cmEditorPrefs as the CodeMirror bundle gives it, in memory. */
export function editorPrefs(log: unknown[][]) {
  const prefs: Record<string, { label: string; on: boolean }> = {
    minimap: { label: 'Minimap', on: true },
    whitespace: { label: 'Show Whitespace', on: false },
    vim: { label: 'Vim <Mode>', on: false },
    notInTheCatalog: { label: 'Other', on: true },
  };
  const listeners: (() => void)[] = [];
  const pref = (name: string) => must(prefs[name], name);
  return {
    names: () => Object.keys(prefs),
    label: (name: string) => pref(name).label,
    get: (name: string) => pref(name).on,
    set: (name: string, on: boolean) => {
      log.push(['editorPref', name, on]);
      pref(name).on = on;
      listeners.forEach((l) => l());
    },
    onChange: (fn: () => void) => {
      listeners.push(fn);
      return () => {
        listeners.splice(listeners.indexOf(fn), 1);
      };
    },
  };
}

const knowledgeKeys = { auto_watch: 'bool', auto_index: 'bool', auto_index_limit: 'number', doc_candidates: ['auto', 'on', 'off'], index_max_files: 'limit', ui_enabled: 'bool', ui_port: 'number' };
const knowledgeValues = { auto_watch: 'true', auto_index: 'false', auto_index_limit: '2147483647', doc_candidates: 'auto', index_max_files: '', ui_enabled: 'false', ui_port: '' };

export function results(overrides: Record<string, unknown> = {}) {
  return {
    getSetting: (key: string) => Promise.resolve(key === 'global' ? { visibleSessionCount: 12, appTheme: 'axiboard', permissionMode: 'acceptEdits', worktreeName: 'feat <x>', addDirs: '/home/user/libs' } : { permissionMode: 'plan', chrome: true }),
    getEffectiveSettings: ok({ sessionMaxAgeDays: 5, mcpEmulation: true, shellProfile: 'auto' }),
    getHarnesses: ok([
      { id: 'claude', label: 'Claude Code', enabled: true },
      { id: 'codex', label: 'Codex', enabled: true },
      { id: 'opencode', label: 'OpenCode', enabled: false },
    ]),
    getShellProfiles: ok([
      { id: 'zsh', name: 'zsh' },
      { id: 'bash', name: 'bash <login>' },
    ]),
    listTemplates: ok({ dir: '/home/user/Axiboard/templates' }),
    getTerminalEngine: ok({ engine: 'hc', version: '0.5.0', source: 'bundled', session: 'ax' }),
    getAppVersion: ok('1.29.1'),
    getUpdaterState: ok({ mode: 'auto', phase: 'idle' }),
    getAgentSquads: ok({ squads: [], changedDefaults: 0, leadCli: 'claude' }),
    getAgentProfiles: ok([]),
    getAgentCatalog: ok({ areas: [], agents: [] }),
    getChangedAgents: ok([]),
    getDatabaseSpace: ok({ bytes: 209715200, freeBytes: 0, compacting: false, parts: [{ part: 'search', bytes: 209715200 }] }),
    patchSetting: (_key: string, patch: Record<string, unknown>) => Promise.resolve('visibleSessionCount' in patch && Number(patch.visibleSessionCount) > 100 ? { ok: false, error: 'At most 100.' } : { ok: true, settings: { ...patch } }),
    getPromptImproverSettings: ok({
      settings: { enabled: true, confirm: false, engine: 'session', context: 'recent', recentTurns: 6, models: { claude: 'sonnet', codex: '', opencode: '' }, timeoutSec: 120, template: null },
      defaultTemplate: 'Rewrite {{prompt}}.',
      clis: ['claude', 'codex'],
    }),
    setPromptImproverSettings: (changes: Record<string, unknown>) =>
      Promise.resolve('timeoutSec' in changes ? { ok: false, error: 'Between 20 and 600.' } : { ok: true, settings: { enabled: true, confirm: false, engine: 'codex', context: 'recent', recentTurns: 6, models: { claude: 'sonnet', codex: '', opencode: '' }, timeoutSec: 120, template: null, ...changes } }),
    getKnowledgeBinary: ok({ binary: { found: { version: '0.6.0', source: 'path', ok: true }, minimum: '0.5.0', pinned: '0.6.0' } }),
    getKnowledgeConfig: ok({ values: knowledgeValues, keys: knowledgeKeys }),
    setKnowledgeConfig: (key: string, value: string) => Promise.resolve(key === 'auto_index_limit' ? { error: 'Not a number.' } : { values: { ...knowledgeValues, [key]: value } }),
    licenseDocuments: undefined,
    'licenseDocuments.list': ok([
      { id: 'app', title: 'Axiboard', kind: 'text' },
      { id: 'third-party', title: 'Third-party software', kind: 'text' },
      { id: 'notices', title: 'Third-party notices', kind: 'page' },
    ]),
    'licenseDocuments.read': (id: string) => Promise.resolve(id === 'app' ? { text: 'MIT License\n\nCopyright <owner>' } : { error: 'Not found.' }),
    'licenseDocuments.open': ok({ error: 'No browser.' }),
    removeProject: ok(undefined),
    getUnattendedSettings: ok({ reserveDay: 20, reserveNight: 5, nightFrom: '23:00', nightTo: '07:00', unread: 'hold', morningAt: '08:00' }),
    ...overrides,
  };
}

export interface View {
  document: Document;
  window: Record<string, unknown> & { addEventListener: Window['addEventListener']; document: Document; openSettingsViewer?: (scope: string, projectPath?: string) => Promise<void> };
  localStorage: { dump(): Record<string, string> };
  dialogs: unknown[];
  fake: { take(): { method: string; args: unknown[] }[]; setResult(method: string, result: unknown): void };
  html(selector?: string): string;
  click(selector: string): Promise<unknown>;
  input(selector: string, value: string): Promise<unknown>;
  change(selector: string, value?: string): Promise<unknown>;
  keydown(selector: string, key: string, init?: Record<string, unknown>): Promise<unknown>;
  emit(method: string, ...args: unknown[]): Promise<number>;
  run(fn: (win: View['window']) => unknown): Promise<unknown>;
  tick(ms: number): Promise<void>;
}

/** The page, the open dialogs, the focus, what is saved, the events and the calls. */
export function shot(view: View, log: unknown[][]) {
  const doc = view.document;
  const active = doc.activeElement?.closest<HTMLElement>('*');
  const viewer = must(doc.getElementById('settings-viewer'));
  const overlays = [...doc.querySelectorAll('body > .new-session-overlay, body > .gg-dialog-overlay')];
  return {
    title: doc.getElementById('settings-viewer-title')?.textContent ?? '',
    viewer: { display: viewer.style.display, scope: viewer.dataset.scope ?? null, projectPath: viewer.dataset.projectPath ?? null, placeholder: must(doc.getElementById('placeholder')).style.display },
    bodyHtml: view.html('#settings-viewer-body'),
    overlaysHtml: overlays.map((o) => golden.normalizeHtml(o)).join('\n'),
    // A focus left inside something hidden is none (a browser drops it; jsdom does so only at times).
    focus: active && active !== doc.body && !active.closest('[hidden]') ? `${active.tagName.toLowerCase()}#${active.id}.${active.className}` : null,
    storage: view.localStorage.dump(),
    themeAttr: doc.documentElement.getAttribute('data-app-theme'),
    dialogs: view.dialogs.splice(0),
    events: log.splice(0),
    calls: view.fake.take(),
  };
}

/** Clicks a checkbox the way a user does: it flips, then `change` fires. */
async function flip(view: View, selector: string) {
  await view.run((win) => {
    const box = must(win.document.querySelector<HTMLInputElement>(selector));
    box.checked = !box.checked;
  });
  await view.change(selector, undefined);
}

function watch(view: View, log: unknown[][]) {
  for (const type of ['app-theme-changed', 'accent-color-changed', 'app-font-changed']) {
    view.window.addEventListener(type, (e: Event) => {
      log.push([type, 'detail' in e ? (e.detail ?? null) : null]);
    });
  }
}

export async function globalScenario(view: View, log: unknown[][]) {
  watch(view, log);
  const out: Record<string, unknown> = {};
  await view.run((win) => win.openSettingsViewer?.('global'));
  out.opened = shot(view, log);
  await view.click('#sv-tab-agents');
  out.agentsTab = shot(view, log);
  await view.keydown('#sv-tab-agents', 'ArrowRight');
  await view.keydown('#sv-tab-editor', 'End');
  out.tabKeys = shot(view, log);
  await view.keydown('#sv-tab-improver', 'Home');
  await flip(view, '#sv-worktree');
  out.toggle = shot(view, log);
  await view.tick(1500);
  out.savedGone = shot(view, log);
  await view.change('#sv-visible-count', '500');
  out.refused = shot(view, log);
  await view.change('#sv-visible-count', '25');
  await view.change('#sv-perm-mode', 'plan');
  await view.change('#sv-worktree-name', '  trimmed  ');
  out.fields = shot(view, log);
  await flip(view, '.sv-harness-toggle[data-harness="codex"]');
  out.harnessOff = shot(view, log);
  await flip(view, '.sv-harness-toggle[data-harness="claude"]');
  out.harnessLast = shot(view, log);
  await view.change('#sv-app-theme', 'dracula');
  out.theme = shot(view, log);
  await view.change('#sv-app-theme', 'axiboard');
  await view.click('.sv-accent-swatch:nth-of-type(2)');
  out.accent = shot(view, log);
  await view.change('#sv-ui-font', 'system');
  await flip(view, '#sv-mcp-emulation');
  out.fontAndNotice = shot(view, log);
  await view.tick(8000);
  await view.emit('onGlobalSettingsChanged', { settings: { visibleSessionCount: 40, chrome: true }, changed: ['visibleSessionCount', 'chrome', 'unknownKey'] });
  out.changedElsewhere = shot(view, log);
  await view.click('#sv-check-updates-btn');
  await view.emit('onUpdaterEvent', { mode: 'auto', phase: 'available', version: '1.30.0' });
  await view.click('#sv-check-updates-btn');
  await view.emit('onUpdaterEvent', { mode: 'auto', phase: 'downloading', version: '1.30.0', percent: 41.6 });
  out.updater = shot(view, log);
  await view.click('#sv-github-btn');
  await view.click('#sv-open-templates');
  out.buttons = shot(view, log);
  await view.input('#sv-search', 'theme');
  out.search = shot(view, log);
  await view.keydown('#sv-search', 'ArrowDown');
  await view.keydown('.settings-search-result[data-index="0"]', 'ArrowDown');
  out.searchKeys = shot(view, log);
  await view.keydown('#sv-search', 'Enter');
  out.searchShown = shot(view, log);
  await view.tick(2000);
  await view.input('#sv-search', 'qqqzz');
  out.noHits = shot(view, log);
  await view.keydown('#sv-search', 'Escape');
  out.searchCleared = shot(view, log);
  await view.click('#sv-tab-editor');
  await flip(view, '.sv-editor-pref[data-pref="whitespace"]');
  out.editor = shot(view, log);
  await view.click('#sv-tab-improver');
  await view.change('[data-pi="engine"]', 'codex');
  await view.change('[data-pi="timeoutSec"]', '5');
  await view.change('[data-pi-model="codex"]', ' gpt-5 ');
  out.improver = shot(view, log);
  await view.emit('onPromptImproverSettingsChanged', { enabled: false, confirm: true, engine: 'session', context: 'none', recentTurns: 0, models: { claude: '', codex: '', opencode: '' }, timeoutSec: 60, template: 'Mine' });
  out.improverElsewhere = shot(view, log);
  await view.click('#sv-tab-knowledge');
  await flip(view, '#sv-kn-auto_watch');
  await view.change('#sv-kn-auto_index_limit', '12');
  out.knowledge = shot(view, log);
  await view.emit('onKnowledgeChanged', { reason: 'config' });
  out.knowledgeElsewhere = shot(view, log);
  await view.click('#sv-tab-application');
  await view.click('#sv-licenses-btn');
  out.licenses = shot(view, log);
  await view.click('.licenses-item:nth-child(2)');
  await view.click('.licenses-item:nth-child(3)');
  out.licensesPicked = shot(view, log);
  await view.keydown('.licenses-close', 'Escape');
  out.licensesClosed = shot(view, log);
  await view.emit('licenseDocuments.onShow');
  out.licensesFromMenu = shot(view, log);
  await view.click('.licenses-close');
  await view.click('#sv-close-btn');
  out.closed = shot(view, log);
  await view.emit('onGlobalSettingsChanged', { settings: { visibleSessionCount: 1 }, changed: ['visibleSessionCount'] });
  out.afterClose = shot(view, log);
  return out;
}

export async function projectScenario(view: View, log: unknown[][]) {
  watch(view, log);
  const out: Record<string, unknown> = {};
  await view.run((win) => win.openSettingsViewer?.('project', PROJECT));
  out.opened = shot(view, log);
  await flip(view, '.use-global-cb[data-field="permissionMode"]');
  out.useGlobalOn = shot(view, log);
  await flip(view, '.use-global-cb[data-field="worktree"]');
  await flip(view, '#sv-worktree');
  out.useGlobalOff = shot(view, log);
  await view.emit('onGlobalSettingsChanged', { settings: { worktreeName: 'from-global', permissionMode: 'default' }, changed: ['worktreeName', 'permissionMode'] });
  out.globalChanged = shot(view, log);
  await view.click('#sv-remove-btn');
  out.removed = shot(view, log);
  return out;
}

/** The improver prompt's editor (a textarea where the CodeMirror bundle is not loaded). */
export async function templateScenario(view: View, log: unknown[][]) {
  watch(view, log);
  const out: Record<string, unknown> = {};
  await view.run((win) => win.openSettingsViewer?.('global'));
  await view.click('#sv-tab-improver');
  view.fake.take();
  await view.click('[data-pi-act="edit"]');
  out.opened = shot(view, log);
  await view.input('.pi-template-host textarea', '   ');
  await view.click('[data-act="save"]');
  out.empty = shot(view, log);
  await view.click('[data-act="default"]');
  await view.click('[data-act="save"]');
  out.savedDefault = shot(view, log);
  await view.click('[data-pi-act="edit"]');
  await view.input('.pi-template-host textarea', 'My own {{prompt}}');
  await view.click('[data-act="save"]');
  out.savedMine = shot(view, log);
  await view.click('[data-pi-act="reset"]');
  out.reset = shot(view, log);
  await view.click('[data-pi-act="edit"]');
  await view.keydown('.pi-template-host textarea', 'Escape');
  out.escaped = shot(view, log);
  await view.click('[data-pi-act="edit"]');
  await view.click('[data-act="cancel"]');
  out.cancelled = shot(view, log);
  return out;
}

const SCENARIOS: Record<string, { run: (view: View, log: unknown[][]) => Promise<unknown>; results: Record<string, unknown>; dialogs?: object }> = {
  template: {
    run: templateScenario,
    results: results({
      setPromptImproverSettings: (changes: Record<string, unknown>) =>
        Promise.resolve({
          ok: true,
          settings: { enabled: true, confirm: false, engine: 'session', context: 'recent', recentTurns: 6, models: { claude: 'sonnet', codex: '', opencode: '' }, timeoutSec: 120, template: null, ...changes },
        }),
    }),
  },
  global: { run: globalScenario, results: results() },
  project: { run: projectScenario, results: results() },
  keepProject: { run: projectScenario, results: results(), dialogs: { confirm: false } },
};

const reactEntry = path.join(import.meta.dirname, 'SettingsPanel.tsx');
for (const [name, s] of Object.entries(SCENARIOS)) {
  test(`settings React equals legacy: ${name}`, { skip: skip || !fs.existsSync(reactEntry), timeout: TIMEOUT }, async () => {
    const log: unknown[][] = [];
    const { renderSettings } = await import('../../../../testing/page-names/views/settings/SettingsPanel');
    const react: View & { unmount(): Promise<void> } = await renderSettings(golden, {
      page: 'index',
      scripts: HELPERS,
      time: NOW,
      globals: { cmEditorPrefs: editorPrefs(log), buildDonateBox },
      results: s.results,
      dialogs: s.dialogs,
    });
    const out = await s.run(react, log);
    await react.unmount();
    golden.matchGolden(`settings-${name}`, out, { dir: GOLDENS });
  });
}
