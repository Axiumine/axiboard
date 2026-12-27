// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// startStatusBar: the bar and the update toast mounted, the resource timer, the activity text, the updater's events, the
// quota timer and the Claude accounts that make the gauge follow the session in front. The stores are the real ones.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dropApi, setApi } from '../../../../testing/apptest-window';
import type { WindowApi } from '../../../common/ipc/types';

const doubles = vi.hoisted(() => ({
  loadProjects: vi.fn(),
  initFilePanel: vi.fn(),
  processViewerMain: vi.fn(),
  commandsMain: vi.fn(),
  improverMain: vi.fn(),
}));

vi.mock('./projects', () => ({ loadProjects: doubles.loadProjects }));
vi.mock('../../views/files/file-panel', () => ({ initFilePanel: doubles.initFilePanel }));
vi.mock('../../views/task-manager/island', () => ({ processViewerMain: doubles.processViewerMain }));
vi.mock('../../views/commands/CommandPalette', () => ({ commandsMain: doubles.commandsMain }));
vi.mock('../../views/prompt-improver/PromptImproverMain', () => ({ improverMain: doubles.improverMain }));

type StatusListener = Parameters<WindowApi['onStatusUpdate']>[0];
type UpdaterListener = Parameters<WindowApi['onUpdaterEvent']>[0];
type HarnessesListener = Parameters<WindowApi['onHarnessesChanged']>[0];
type AccountsListener = Parameters<WindowApi['onClaudeAccountsChanged']>[0];
let handlers: { status?: StatusListener; updater?: UpdaterListener; harnesses?: HarnessesListener; accounts?: AccountsListener } = {};
const unsubscribe = (): void => {};
const watchHarnesses = () =>
  vi.fn((handler: HarnessesListener) => {
    handlers.harnesses = handler;
    return unsubscribe;
  });
const watchAccounts = () =>
  vi.fn((handler: AccountsListener) => {
    handlers.accounts = handler;
    return unsubscribe;
  });

const api = {
  getProcessUsage: vi.fn(),
  getUsage: vi.fn(),
  getCodexUsage: vi.fn(),
  getClaudeAccounts: vi.fn(),
  getSidebarCounts: vi.fn(),
  updaterInstall: vi.fn(),
  onStatusUpdate: vi.fn((handler: StatusListener) => {
    handlers.status = handler;
    return unsubscribe;
  }),
  onUpdaterEvent: vi.fn((handler: UpdaterListener) => {
    handlers.updater = handler;
    return unsubscribe;
  }),
  onHarnessesChanged: watchHarnesses(),
  onClaudeAccountsChanged: watchAccounts(),
};

async function load() {
  vi.resetModules();
  delete window.__ax;
  const sb = await import('./status-bar');
  const view = await import('./StatusBar');
  const accounts = await import('../../state/claude-accounts');
  const state = await import('./state');
  return { sb, view, accounts, state };
}

const accountList = [
  { id: '/a1', label: 'one', dir: '/a1', signedIn: true },
  { id: '/a2', label: 'two', dir: '/a2', signedIn: true },
];
const oneAccount = { current: '/a1', pending: false, accounts: accountList.slice(0, 1) };
const listeners: [string, EventListenerOrEventListenerObject][] = [];
const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  handlers = {};
  for (const fn of [api.updaterInstall, api.onStatusUpdate, api.onUpdaterEvent, api.onHarnessesChanged, api.onClaudeAccountsChanged]) fn.mockClear();
  api.getProcessUsage.mockReset().mockResolvedValue({ owners: [], totalMemBytes: 0, disks: [] });
  api.getUsage.mockReset().mockResolvedValue({ session: 10 });
  api.getCodexUsage.mockReset().mockResolvedValue({});
  api.getClaudeAccounts.mockReset().mockResolvedValue(oneAccount);
  api.getSidebarCounts.mockReset().mockResolvedValue({ plans: 0, openedFiles: [] });
  const add = document.addEventListener.bind(document);
  vi.spyOn(document, 'addEventListener').mockImplementation((type: string, listener: EventListenerOrEventListenerObject) => {
    listeners.push([type, listener]);
    add(type, listener);
  });
  doubles.loadProjects.mockReset();
  doubles.initFilePanel.mockReset();
  doubles.processViewerMain.mockReset();
  doubles.commandsMain.mockReset();
  doubles.improverMain.mockReset();
  setApi(api);
  document.body.innerHTML = '<div id="status-bar"></div><div id="update-toast" class="hidden"></div>';
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const [type, listener] of listeners.splice(0)) document.removeEventListener(type, listener);
  document.body.innerHTML = '';
  localStorage.clear();
  api.onHarnessesChanged = watchHarnesses();
  api.onClaudeAccountsChanged = watchAccounts();
  dropApi();
});

describe('the bar and the toast', () => {
  it('draw the bar, and open the Task Manager from the resources in the main window', async () => {
    const { sb } = await load();
    const open = vi.fn();
    doubles.processViewerMain.mockReturnValue({ open });
    sb.startStatusBar();
    await flush();
    expect(document.getElementById('status-bar-info')).not.toBeNull();
    document.getElementById('status-bar-resources')?.click();
    expect(open).toHaveBeenCalledTimes(1);
    document.getElementById('status-bar-resources')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    document.getElementById('status-bar-resources')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    expect(open).toHaveBeenCalledTimes(2);
  });

  it('report a missing Task Manager as a call of an undefined name', async () => {
    const { sb } = await load();
    const errors: string[] = [];
    const onError = (event: ErrorEvent): void => {
      const failure: unknown = Reflect.get(event, 'error');
      errors.push(failure instanceof Error ? failure.message : String(failure));
      event.preventDefault();
    };
    window.addEventListener('error', onError);
    sb.startStatusBar();
    document.getElementById('status-bar-resources')?.click();
    window.removeEventListener('error', onError);
    expect(errors).toEqual(['openProcessViewer is not a function']);
  });

  it('give a project window or a session window a bar whose resources do not open anything', async () => {
    const { sb, state } = await load();
    state.setProjectWindowInfo({});
    const open = vi.fn();
    doubles.processViewerMain.mockReturnValue({ open });
    sb.startStatusBar();
    document.getElementById('status-bar-resources')?.click();
    document.getElementById('status-bar-resources')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(open).not.toHaveBeenCalled();
  });

  it('open the Stats tab from the gauge, when the sidebar has it', async () => {
    const { sb } = await load();
    sb.startStatusBar();
    expect(() => document.getElementById('status-bar-quota')?.click()).not.toThrow();
    const tab = document.createElement('button');
    tab.className = 'sidebar-tab';
    tab.dataset.tab = 'stats';
    const clicked = vi.fn();
    tab.addEventListener('click', clicked);
    document.body.append(tab);
    document.getElementById('status-bar-quota')?.click();
    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it('work in a page that has neither the bar nor the toast', async () => {
    const { sb } = await load();
    document.body.innerHTML = '';
    expect(() => sb.startStatusBar()).not.toThrow();
    await flush();
    expect(api.onUpdaterEvent).toHaveBeenCalled();
  });
});

describe('the timers', () => {
  it('measure the resources at once, every 15 seconds, and when the window comes back', async () => {
    const { sb } = await load();
    sb.startStatusBar();
    await flush();
    expect(api.getProcessUsage).toHaveBeenCalledTimes(1);
    expect(api.getSidebarCounts).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(15000);
    expect(api.getProcessUsage).toHaveBeenCalledTimes(2);
    expect(api.getSidebarCounts).toHaveBeenCalledTimes(2);

    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    await flush();
    expect(api.getProcessUsage).toHaveBeenCalledTimes(2);
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    await flush();
    expect(api.getProcessUsage).toHaveBeenCalledTimes(3);
  });

  it('read the quota at once and every five minutes', async () => {
    const { sb } = await load();
    sb.startStatusBar();
    await flush();
    expect(api.getUsage).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
    expect(api.getUsage).toHaveBeenCalledTimes(2);
  });

  it('read the quota and the projects again when a CLI is switched on or off', async () => {
    const { sb } = await load();
    sb.startStatusBar();
    await flush();
    api.getUsage.mockClear();
    handlers.harnesses?.();
    await flush();
    expect(api.getUsage).toHaveBeenCalledTimes(1);
    expect(doubles.loadProjects).toHaveBeenCalledWith({ resort: true });
  });

  it('start on a desktop that has no such event', async () => {
    const { sb } = await load();
    Reflect.deleteProperty(api, 'onHarnessesChanged');
    Reflect.deleteProperty(api, 'onClaudeAccountsChanged');
    expect(() => sb.startStatusBar()).not.toThrow();
    expect(handlers.harnesses).toBeUndefined();
    expect(handlers.accounts).toBeUndefined();
  });
});

describe('the activity text', () => {
  it('shows what main says, and takes it away after a done message, or at once for an empty one', async () => {
    const { sb, view } = await load();
    sb.startStatusBar();
    handlers.status?.('Indexing', undefined);
    expect(view.statusBarView.get().activity).toEqual({ text: 'Indexing', className: '' });
    await vi.advanceTimersByTimeAsync(10000);
    expect(view.statusBarView.get().activity.text).toBe('Indexing');

    handlers.status?.('Indexed', 'done');
    expect(view.statusBarView.get().activity).toEqual({ text: 'Indexed', className: 'status-done' });
    await vi.advanceTimersByTimeAsync(2999);
    expect(view.statusBarView.get().activity.text).toBe('Indexed');
    await vi.advanceTimersByTimeAsync(1);
    expect(view.statusBarView.get().activity).toEqual({ text: '', className: '' });

    handlers.status?.('Again', 'done');
    handlers.status?.('', undefined);
    expect(view.statusBarView.get().activity.text).toBe('');
    await vi.advanceTimersByTimeAsync(0);
    expect(view.statusBarView.get().activity).toEqual({ text: '', className: '' });
  });
});

describe('the Claude accounts', () => {
  async function started() {
    const loaded = await load();
    loaded.sb.startStatusBar();
    await flush();
    api.getUsage.mockClear();
    api.getClaudeAccounts.mockClear();
    api.getCodexUsage.mockClear();
    return loaded;
  }

  it('are loaded at the start', async () => {
    const { sb, accounts } = await load();
    sb.startStatusBar();
    await flush();
    expect(api.getClaudeAccounts).toHaveBeenCalledWith(null);
    expect(accounts.claudeAccounts.get()).toEqual(accountList.slice(0, 1));
  });

  it('make the gauge follow the session in front once there are several, for its bars only', async () => {
    const { accounts, state } = await started();
    state.app.activeSessionId = 's1';
    api.getClaudeAccounts.mockResolvedValue({ current: '/a2', pending: false, accounts: accountList });
    accounts.claudeAccounts.set(accountList);
    await flush();
    expect(api.getClaudeAccounts).toHaveBeenCalledWith('s1');
    expect(api.getUsage).toHaveBeenCalledWith('/a2');
    expect(api.getCodexUsage).not.toHaveBeenCalled();
  });

  it('leave the gauge alone while the accounts stay several', async () => {
    const { accounts } = await started();
    accounts.claudeAccounts.set(accountList);
    await flush();
    api.getUsage.mockClear();
    accounts.claudeAccounts.set([...accountList, { id: '/a3', label: 'three', dir: '/a3', signedIn: true }]);
    await flush();
    expect(api.getUsage).not.toHaveBeenCalled();
  });

  it('do not follow the session in front in a project window', async () => {
    const loaded = await load();
    loaded.state.setProjectWindowInfo({});
    loaded.sb.startStatusBar();
    await flush();
    api.getUsage.mockClear();
    loaded.accounts.claudeAccounts.set(accountList);
    await flush();
    expect(api.getUsage).not.toHaveBeenCalled();
  });

  it('are read again when main says the list changed, or says a session got its account while there is one account', async () => {
    const { accounts } = await started();
    handlers.accounts?.(null);
    await flush();
    expect(api.getClaudeAccounts).toHaveBeenCalledTimes(1);
    handlers.accounts?.('s1');
    await flush();
    expect(api.getClaudeAccounts).toHaveBeenCalledTimes(2);
    expect(api.getUsage).not.toHaveBeenCalled();
    expect(accounts.claudeAccounts.get()).toHaveLength(1);
  });

  it('follow the account of the session in front when main says it got one, with several accounts', async () => {
    const { accounts, state } = await started();
    accounts.claudeAccounts.set(accountList);
    await flush();
    api.getClaudeAccounts.mockClear();
    api.getUsage.mockClear();
    state.app.activeSessionId = 's1';
    handlers.accounts?.('other');
    await flush();
    expect(api.getUsage).not.toHaveBeenCalled();
    handlers.accounts?.('s1');
    await flush();
    expect(api.getUsage).toHaveBeenCalledTimes(1);
  });

  it('are followed when another session comes to the front, with several accounts only', async () => {
    const { accounts } = await started();
    accounts.sessionInFront.set('s1');
    await flush();
    expect(api.getUsage).not.toHaveBeenCalled();
    accounts.claudeAccounts.set(accountList);
    await flush();
    api.getUsage.mockClear();
    accounts.sessionInFront.set('s2');
    await flush();
    expect(api.getUsage).toHaveBeenCalledTimes(1);
  });
});

describe('the limits the gauge read', () => {
  it('reach the offer, also when there is nothing to show', async () => {
    const full = { limits: [{ kind: 'session', percent: 100 }] };
    api.getUsage.mockResolvedValue(full);
    api.getCodexUsage.mockResolvedValue({ limitReached: true });
    const { sb } = await load();
    const { limitsReached } = await import('./limit-offer');
    await sb.refreshQuotaGauge();
    expect(limitsReached.get()).toEqual({ claude: true, codex: true });
    // Only Claude is read again when another session comes to the front: Codex's limit stays.
    api.getUsage.mockResolvedValue({});
    await sb.refreshQuotaGauge({ sessionOnly: true });
    expect(limitsReached.get()).toEqual({ claude: false, codex: true });
    api.getCodexUsage.mockRejectedValue(new Error('signed out'));
    await sb.refreshQuotaGauge();
    expect(limitsReached.get()).toEqual({ claude: false, codex: false });
  });
});

describe('the other panels', () => {
  it('start the file panel and the Commands button, then the prompt improver', async () => {
    const { sb } = await load();
    const initPromptImprover = vi.fn();
    doubles.commandsMain.mockReturnValue({ initCommandCatalog: () => Promise.resolve() });
    doubles.improverMain.mockReturnValue({ initPromptImprover });
    sb.startStatusBar();
    await flush();
    expect(doubles.initFilePanel).toHaveBeenCalledTimes(1);
    expect(initPromptImprover).toHaveBeenCalledTimes(1);
  });

  it('go on without the Commands button, or without the prompt improver', async () => {
    const { sb } = await load();
    doubles.commandsMain.mockReturnValue({ initCommandCatalog: () => Promise.resolve() });
    doubles.improverMain.mockReturnValue(null);
    sb.startStatusBar();
    await flush();
    expect(doubles.initFilePanel).toHaveBeenCalledTimes(1);
    doubles.commandsMain.mockReturnValue(null);
    sb.startStatusBar();
    await flush();
    expect(doubles.initFilePanel).toHaveBeenCalledTimes(2);
  });
});
