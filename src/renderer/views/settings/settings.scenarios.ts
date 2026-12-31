// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Settings page in a jsdom test: the elements of index.html the page draws into, a window.api that answers like the
// app's, the theme, accent and font objects of the head script, and the neighbours the page reaches as stand-ins. Each test
// file mocks the modules with `factories` (vi.mock(path, async () => (await import('./settings.scenarios')).factories.name())).
import { vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../../../common/installers/prompt';
import { openSessions } from '../../app/shell/state';
import { byId, first, instance, must } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';

export type Fn = ReturnType<typeof vi.fn>;
export type Api = Record<string, Fn | undefined> & { licenseDocuments?: { list: Fn; read: Fn; open: Fn; onShow: Fn } };
/** An object of the page with a method the tests watch, and whatever else it has. */
type Named<M extends string> = Record<M, Fn> & Record<string, unknown>;
/** The window as the page's scripts leave it: the preload's api and the head script's objects, as the tests give them. */
export type PageWorld = Record<string, unknown> & { api?: Api; AccentColor?: Named<'apply'>; AppTheme?: Named<'apply'>; AppFont?: Named<'apply'>; cmEditorPrefs?: Named<'set'> };
export const w = unchecked<PageWorld>(window);

export const stubs = {
  hideProjectChrome: vi.fn(),
  reopenCoveredOverview: vi.fn(() => false),
  loadProjects: vi.fn(() => Promise.resolve()),
  knInstallAgents: vi.fn((done?: () => void) => {
    done?.();
    return Promise.resolve();
  }),
  confirm: vi.fn((message?: string): boolean => typeof message === 'string'),
};

export const factories = {
  routing: () => ({ hideProjectChrome: stubs.hideProjectChrome }),
  overview: () => ({ reopenCoveredOverview: stubs.reopenCoveredOverview }),
  projects: () => ({ loadProjects: stubs.loadProjects }),
  agents: () => ({ knInstallAgents: stubs.knInstallAgents }),
};

const ok = (value: unknown) => () => Promise.resolve(value);

const UNATTENDED = { reserveDay: 20, reserveNight: 5, nightFrom: '23:00', nightTo: '07:00', unread: 'hold', morningAt: '08:00' };

const KNOWLEDGE_KEYS = { auto_watch: 'bool', auto_index: 'bool', auto_index_limit: 'number', doc_candidates: ['auto', 'on', 'off'], index_max_files: 'limit', ui_enabled: 'bool', ui_port: 'number' };
const KNOWLEDGE_VALUES = { auto_watch: 'true', auto_index: 'false', auto_index_limit: '100', doc_candidates: 'auto', index_max_files: '', ui_enabled: 'false', ui_port: '' };
const IMPROVER = {
  settings: { enabled: true, confirm: false, engine: 'session', context: 'recent', recentTurns: 6, models: { claude: 'sonnet', codex: '', opencode: '' }, timeoutSec: 120, template: null },
  defaultTemplate: 'Rewrite {{prompt}}.',
  clis: ['claude', 'codex'],
};

/** The api's answers; a test replaces the ones it cares about. */
export function defaultApi(): Api {
  return {
    getSetting: vi.fn((key: string) => Promise.resolve(key === 'global' ? { visibleSessionCount: 12, appTheme: 'axiboard' } : { permissionMode: 'plan' })),
    getEffectiveSettings: vi.fn(ok({ sessionMaxAgeDays: 5, mcpEmulation: true })),
    getHarnesses: vi.fn(
      ok([
        { id: 'claude', label: 'Claude Code', enabled: true },
        { id: 'codex', label: 'Codex', enabled: true },
      ]),
    ),
    getShellProfiles: vi.fn(ok([{ id: 'zsh', name: 'zsh' }])),
    patchSetting: vi.fn((_key: string, patch: Record<string, unknown>) => Promise.resolve({ ok: true, settings: { ...patch } })),
    listTemplates: vi.fn(ok({ dir: '/templates' })),
    getTerminalEngine: vi.fn(ok({ engine: 'hc', version: '0.5.0', source: 'bundled', session: 'ax' })),
    getAppVersion: vi.fn(ok('1.0.0')),
    onUpdaterEvent: vi.fn(() => () => {}),
    getUpdaterState: vi.fn(ok({ mode: 'auto', phase: 'idle' })),
    updaterCheck: vi.fn(ok(undefined)),
    getDatabaseSpace: vi.fn(ok({ bytes: 209715200, freeBytes: 0, compacting: false, parts: [{ part: 'search', bytes: 209715200 }] })),
    openPath: vi.fn(),
    openExternal: vi.fn(),
    removeProject: vi.fn(ok(undefined)),
    getPromptImproverSettings: vi.fn(ok(IMPROVER)),
    setPromptImproverSettings: vi.fn((changes: Record<string, unknown>) => Promise.resolve({ ok: true, settings: { ...IMPROVER.settings, ...changes } })),
    getKnowledgeBinary: vi.fn(ok({ binary: { found: { version: '0.6.0', source: 'path', ok: true }, minimum: '0.5.0', pinned: '0.6.0' } })),
    getKnowledgeConfig: vi.fn(ok({ values: KNOWLEDGE_VALUES, keys: KNOWLEDGE_KEYS })),
    setKnowledgeConfig: vi.fn((key: string, value: string) => Promise.resolve({ values: { ...KNOWLEDGE_VALUES, [key]: value } })),
    getClaudeAccounts: vi.fn(ok({ accounts: [] })),
    getUnattendedSettings: vi.fn(ok(UNATTENDED)),
    saveUnattendedSettings: vi.fn((change: Record<string, unknown>) => Promise.resolve({ ...UNATTENDED, ...change })),
    getInstallers: vi.fn(ok({ installers: [], runs: {}, settings: { ...DEFAULT_SETTINGS }, changedDefaults: 0, clis: ['claude', 'codex'] })),
    onInstallersChanged: vi.fn(() => () => {}),
    getAgentSquads: vi.fn(ok({ squads: [], changedDefaults: 0, leadCli: 'claude' })),
    getAgentProfiles: vi.fn(ok([])),
    getAgentCatalog: vi.fn(ok({ areas: [], agents: [] })),
    getChangedAgents: vi.fn(ok([])),
    onAgentSquadsChanged: vi.fn(() => () => {}),
    onAgentProfilesChanged: vi.fn(() => () => {}),
  };
}

const PAGE = `
  <div id="settings-viewer" style="display:none"><div id="settings-viewer-title"></div><div id="settings-viewer-body"></div></div>
  <div id="placeholder" style="display:none"></div><div id="terminal-area" style="display:none"></div><div id="terminal-header" style="display:none"></div>
  <div id="plan-viewer"></div><div id="stats-viewer"></div><div id="memory-viewer"></div><div id="jsonl-viewer"></div><div id="process-viewer"></div>`;

/** The page, the api (`extra` replaces answers) and the head script's objects; `accent` leaves them out. */
export function resetPage(extra: Partial<Api> = {}, { accent = true }: { accent?: boolean } = {}): Api {
  for (const fn of Object.values(stubs)) fn.mockClear();
  stubs.reopenCoveredOverview.mockReturnValue(false);
  document.body.replaceChildren(...new DOMParser().parseFromString(PAGE, 'text/html').body.childNodes);
  document.documentElement.removeAttribute('data-app-theme');
  localStorage.clear();
  sessionStorage.clear();
  openSessions.clear();
  const api = { ...defaultApi(), ...extra } as Api;
  w.api = api;
  vi.spyOn(window, 'confirm').mockImplementation(stubs.confirm);
  w.AppTheme = { apply: vi.fn() };
  w.AppFont = { apply: vi.fn() };
  if (accent) {
    w.AccentColor = {
      DEFAULT: '#8088ff',
      PRESETS: [
        { color: '#8088ff', label: 'Violet' },
        { color: '#ff8080', label: 'Red' },
      ],
      normalize: (c: unknown) => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : '#8088ff'),
      apply: vi.fn((c: unknown) => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : '#8088ff')),
    };
  } else {
    delete w.AccentColor;
  }
  return api;
}

export function dropPage(): void {
  document.body.innerHTML = '';
  delete w.api;
  delete w.AccentColor;
  delete w.AppTheme;
  delete w.AppFont;
}

/**
 * Draws the page once and lets it go, as a test file loads (`await drawOnce(...)` at its top level). The first page a file
 * draws takes about twice as long as the next ones, about two seconds on a loaded computer, and the loading of a file has no
 * time limit: each test then pays only for its own page.
 */
export async function drawOnce(open: () => Promise<unknown>, close: () => void): Promise<void> {
  resetPage();
  try {
    await open();
  } finally {
    close();
    dropPage();
  }
}

export const body = (): HTMLElement => byId('settings-viewer-body');
export const q = (selector: string): HTMLElement => first(body(), selector);
export const qi = (selector: string): HTMLInputElement => must(body().querySelector<HTMLInputElement>(selector), selector);
export const qs = (selector: string): HTMLSelectElement => must(body().querySelector<HTMLSelectElement>(selector), selector);
export const flushAll = async (times = 6): Promise<void> => {
  for (let i = 0; i < times; i++) await Promise.resolve();
};

export type Followers = { settings: (event: unknown) => void; knowledge: (event: unknown) => void; off: Fn; offKnowledge: Fn };

/** Makes the api hand out the listeners the page registers for changes made elsewhere. */
export function followers(api: Api): Followers {
  const out = { settings: () => {}, knowledge: () => {}, off: vi.fn(), offKnowledge: vi.fn() } as Followers;
  api.onGlobalSettingsChanged = vi.fn((cb: (event: unknown) => void) => {
    out.settings = cb;
    return out.off;
  });
  api.onKnowledgeChanged = vi.fn((cb: (event: unknown) => void) => {
    out.knowledge = cb;
    return out.offKnowledge;
  });
  return out;
}

/** A user changing a control: its value set, then `change`. */
export function setValue(el: Element, value: string): void {
  Reflect.set(el, 'value', value);
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

/** A user clicking a checkbox: it flips, then `change`. */
export function flip(el: Element): void {
  const box = instance(el, HTMLInputElement);
  box.checked = !box.checked;
  box.dispatchEvent(new Event('change', { bubbles: true }));
}

/** The item at `index`, or a failure that says so (a list read by position, in a form both type checks accept). */
export function nth<T>(list: readonly T[], index: number): T {
  const item = list.at(index);
  if (item === undefined) throw new Error(`no item at ${index}`);
  return item;
}
