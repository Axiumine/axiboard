// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// startStatusBar: the bar and the update toast mounted, the resource timer, the activity text, the updater's events, the
// quota timer and the Claude accounts that make the gauge follow the session in front. The stores are the real ones.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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

type Handler = (...args: never[]) => void;
let handlers: { status?: Handler; updater?: Handler; harnesses?: Handler; accounts?: Handler } = {};

const api = {
  getProcessUsage: vi.fn(),
  getUsage: vi.fn(),
  getCodexUsage: vi.fn(),
  getClaudeAccounts: vi.fn(),
  getSidebarCounts: vi.fn(),
  updaterInstall: vi.fn(),
  onStatusUpdate: vi.fn((handler: Handler) => { handlers.status = handler; }),
  onUpdaterEvent: vi.fn((handler: Handler) => { handlers.updater = handler; }),
  onHarnessesChanged: vi.fn((handler: Handler) => { handlers.harnesses = handler; }) as unknown as ((handler: Handler) => void) | undefined,
  onClaudeAccountsChanged: vi.fn((handler: Handler) => { handlers.accounts = handler; }) as unknown as ((handler: Handler) => void) | undefined,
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

const accountList = [{ id: '/a1', label: 'one', dir: '/a1' }, { id: '/a2', label: 'two', dir: '/a2' }];
const oneAccount = { current: '/a1', pending: false, accounts: accountList.slice(0, 1) };
const listeners: [string, EventListenerOrEventListenerObject][] = [];
const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  handlers = {};
  for (const fn of [api.updaterInstall, api.onStatusUpdate, api.onUpdaterEvent, api.onHarnessesChanged, api.onClaudeAccountsChanged]) vi.mocked(fn as () => void).mockClear();
  api.getProcessUsage.mockReset().mockResolvedValue({ owners: [], totalMemBytes: 0, disks: [] });
  api.getUsage.mockReset().mockResolvedValue({ session: 10 });
  api.getCodexUsage.mockReset().mockResolvedValue({});
  api.getClaudeAccounts.mockReset().mockResolvedValue(oneAccount);
  api.getSidebarCounts.mockReset().mockResolvedValue({ plans: 0, openedFiles: [] });
  const add = document.addEventListener.bind(document);
  vi.spyOn(document, 'addEventListener').mockImplementation((type: string, listener: EventListenerOrEventListenerObject) => { listeners.push([type, listener]); add(type, listener); });
  doubles.loadProjects.mockReset();
  doubles.initFilePanel.mockReset();
  doubles.processViewerMain.mockReset();
  doubles.commandsMain.mockReset();
  doubles.improverMain.mockReset();
  (window as unknown as { api: unknown }).api = api;
  document.body.innerHTML = '<div id="status-bar"></div><div id="update-toast" class="hidden"></div>';
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const [type, listener] of listeners.splice(0)) document.removeEventListener(type, listener);
  document.body.innerHTML = '';
  localStorage.clear();
  api.onHarnessesChanged = vi.fn((handler: Handler) => { handlers.harnesses = handler; });
  api.onClaudeAccountsChanged = vi.fn((handler: Handler) => { handlers.accounts = handler; });
  delete (window as unknown as { api?: unknown }).api;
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
    const onError = (event: ErrorEvent): void => { errors.push((event.error as Error).message); event.preventDefault(); };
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
    api.onHarnessesChanged = undefined;
    api.onClaudeAccountsChanged = undefined;
    expect(() => sb.startStatusBar()).not.toThrow();
    expect(handlers.harnesses).toBeUndefined();
    expect(handlers.accounts).toBeUndefined();
  });
});

describe('the activity text', () => {
  it('shows what main says, and takes it away after a done message, or at once for an empty one', async () => {
    const { sb, view } = await load();
    sb.startStatusBar();
    handlers.status?.('Indexing' as never, undefined as never);
    expect(view.statusBarView.get().activity).toEqual({ text: 'Indexing', className: '' });
    await vi.advanceTimersByTimeAsync(10000);
    expect(view.statusBarView.get().activity.text).toBe('Indexing');

    handlers.status?.('Indexed' as never, 'done' as never);
    expect(view.statusBarView.get().activity).toEqual({ text: 'Indexed', className: 'status-done' });
    await vi.advanceTimersByTimeAsync(2999);
    expect(view.statusBarView.get().activity.text).toBe('Indexed');
    await vi.advanceTimersByTimeAsync(1);
    expect(view.statusBarView.get().activity).toEqual({ text: '', className: '' });

    handlers.status?.('Again' as never, 'done' as never);
    handlers.status?.('' as never, undefined as never);
    expect(view.statusBarView.get().activity.text).toBe('');
    await vi.advanceTimersByTimeAsync(0);
    expect(view.statusBarView.get().activity).toEqual({ text: '', className: '' });
  });
});

describe('the updater events', () => {
  async function started() {
    const loaded = await load();
    loaded.sb.startStatusBar();
    const send = (type: string, payload: Record<string, unknown> = {}) => (handlers.updater as unknown as (type: string, payload: unknown) => void)(type, payload);
    return { ...loaded, send, text: () => loaded.view.statusBarView.get().updater };
  }

  it('say what the update is doing', async () => {
    const { send, text } = await started();
    send('checking');
    expect(text()).toBe('Checking for updates…');
    send('update-available', { version: '2.0.0' });
    expect(text()).toBe('Downloading v2.0.0…');
    send('download-progress', { percent: 41.6 });
    expect(text()).toBe('Updating… 42%');
    send('something-else');
    expect(text()).toBe('Updating… 42%');
  });

  it('clear "Up to date" after 3 seconds and "Update check failed" after 5', async () => {
    const { send, text } = await started();
    send('update-not-available');
    expect(text()).toBe('Up to date');
    await vi.advanceTimersByTimeAsync(3000);
    expect(text()).toBe('');
    send('error');
    expect(text()).toBe('Update check failed');
    await vi.advanceTimersByTimeAsync(5000);
    expect(text()).toBe('');
  });

  it('offer a downloaded update in a toast, with the name of the release when it says more, and Restart', async () => {
    const { send, view } = await started();
    send('update-downloaded', { version: '2.0.0', releaseName: 'Big release' });
    await flush();
    expect(view.statusBarView.get().updater).toBe('v2.0.0 ready — restart to apply'.replace('apply', 'update'));
    expect(view.updateToastView.get()).toEqual({ version: '2.0.0', releaseName: 'Big release', shown: true });
    const toast = document.getElementById('update-toast') as HTMLElement;
    expect(toast.classList.contains('hidden')).toBe(false);
    expect(toast.textContent).toContain('Big release');
    document.getElementById('update-restart-btn')?.click();
    expect(api.updaterInstall).toHaveBeenCalledTimes(1);
  });

  it('keep the version dismissed even when the toast went before the click was handled', async () => {
    const { send, view } = await started();
    send('update-downloaded', { version: '3.0.0' });
    await flush();
    const later = document.getElementById('update-dismiss-btn') as HTMLElement;
    view.updateToastView.set(null);
    later.click();
    expect(view.updateToastView.get()).toBeNull();
    expect(localStorage.getItem('update-dismissed')).toBe('3.0.0');
  });

  it('hide the toast on Later and do not offer that version again', async () => {
    const { send, view } = await started();
    send('update-downloaded', { version: '2.0.0' });
    await flush();
    document.getElementById('update-dismiss-btn')?.click();
    await flush();
    expect(view.updateToastView.get()).toMatchObject({ version: '2.0.0', shown: false });
    expect(localStorage.getItem('update-dismissed')).toBe('2.0.0');
    expect((document.getElementById('update-toast') as HTMLElement).classList.contains('hidden')).toBe(true);

    view.updateToastView.set(null);
    send('update-downloaded', { version: '2.0.0' });
    expect(view.updateToastView.get()).toBeNull();
    send('update-downloaded', { version: '2.0.1' });
    expect(view.updateToastView.get()).toMatchObject({ version: '2.0.1', shown: true });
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
    accounts.claudeAccounts.set(accountList as never);
    await flush();
    expect(api.getClaudeAccounts).toHaveBeenCalledWith('s1');
    expect(api.getUsage).toHaveBeenCalledWith('/a2');
    expect(api.getCodexUsage).not.toHaveBeenCalled();
  });

  it('leave the gauge alone while the accounts stay several', async () => {
    const { accounts } = await started();
    accounts.claudeAccounts.set(accountList as never);
    await flush();
    api.getUsage.mockClear();
    accounts.claudeAccounts.set([...accountList, { id: '/a3', label: 'three', dir: '/a3' }] as never);
    await flush();
    expect(api.getUsage).not.toHaveBeenCalled();
  });

  it('do not follow the session in front in a project window', async () => {
    const loaded = await load();
    loaded.state.setProjectWindowInfo({});
    loaded.sb.startStatusBar();
    await flush();
    api.getUsage.mockClear();
    loaded.accounts.claudeAccounts.set(accountList as never);
    await flush();
    expect(api.getUsage).not.toHaveBeenCalled();
  });

  it('are read again when main says the list changed, or says a session got its account while there is one account', async () => {
    const { accounts } = await started();
    handlers.accounts?.(null as never);
    await flush();
    expect(api.getClaudeAccounts).toHaveBeenCalledTimes(1);
    handlers.accounts?.('s1' as never);
    await flush();
    expect(api.getClaudeAccounts).toHaveBeenCalledTimes(2);
    expect(api.getUsage).not.toHaveBeenCalled();
    expect(accounts.claudeAccounts.get()).toHaveLength(1);
  });

  it('follow the account of the session in front when main says it got one, with several accounts', async () => {
    const { accounts, state } = await started();
    accounts.claudeAccounts.set(accountList as never);
    await flush();
    api.getClaudeAccounts.mockClear();
    api.getUsage.mockClear();
    state.app.activeSessionId = 's1';
    handlers.accounts?.('other' as never);
    await flush();
    expect(api.getUsage).not.toHaveBeenCalled();
    handlers.accounts?.('s1' as never);
    await flush();
    expect(api.getUsage).toHaveBeenCalledTimes(1);
  });

  it('are followed when another session comes to the front, with several accounts only', async () => {
    const { accounts } = await started();
    accounts.sessionInFront.set('s1');
    await flush();
    expect(api.getUsage).not.toHaveBeenCalled();
    accounts.claudeAccounts.set(accountList as never);
    await flush();
    api.getUsage.mockClear();
    accounts.sessionInFront.set('s2');
    await flush();
    expect(api.getUsage).toHaveBeenCalledTimes(1);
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
