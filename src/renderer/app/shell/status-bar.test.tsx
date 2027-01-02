// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The status bar's logic: the counts, the memory of the rows, the resources, the quota gauges of both
// CLIs and the Claude accounts. The store of the bar, the accounts' store and the usage maths are the real ones.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dropApi, setApi } from '../../../../testing/apptest-window';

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

const GB = 1024 ** 3;

const api = {
  getProcessUsage: vi.fn(),
  getUsage: vi.fn(),
  getCodexUsage: vi.fn(),
  getClaudeAccounts: vi.fn(),
  getSidebarCounts: vi.fn(),
};

/** A fresh copy of the module and of the stores it shares with the bar (they hold module state). */
async function load() {
  vi.resetModules();
  delete window.__ax;
  const sb = await import('./status-bar');
  const view = await import('./StatusBar');
  const accounts = await import('../../state/claude-accounts');
  const state = await import('./state');
  const figures = await import('../../views/sidebar/tab-figures');
  return { sb, view, accounts, state, figures };
}

const usage = (extra: Record<string, unknown> = {}) => ({
  owners: [{ kind: 'session', id: 's1', rssBytes: 3 * GB, processCount: 2 }],
  totalMemBytes: 16 * GB,
  usedMemBytes: 8 * GB,
  disks: [{ totalBytes: 500 * GB, freeBytes: 250 * GB, name: 'main' }],
  platform: 'linux',
  ...extra,
});

beforeEach(() => {
  for (const fn of Object.values(doubles)) fn.mockReset();
  for (const fn of Object.values(api)) fn.mockReset();
  api.getSidebarCounts.mockResolvedValue({ plans: 2, openedFiles: ['/a', '/b'] });
  setApi(api);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
  localStorage.clear();
  dropApi();
});

describe('renderDefaultStatus', () => {
  it('counts the sessions and the folders, the running ones and the active projects', async () => {
    const { sb, view, state, figures } = await load();
    state.app.cachedAllProjects = [
      { projectPath: '/a', sessions: [{ sessionId: '1' }, { sessionId: '2', archived: 1 }] },
      { projectPath: '/b', sessions: [] },
    ];
    state.app.activePtyIds = new Set(['1']);
    Object.assign(state.app, { cachedProjectTreeAll: { projects: [{ status: 'active' }, { status: 'active' }, { status: 'archived' }] } });
    sb.renderDefaultStatus();
    expect(view.statusBarView.get().info).toBe('1/2 sessions · 2 folders · 2 projects');
    expect(view.statusBarView.get().infoTip).toBe('1 running out of 2 sessions: 1 active, 1 archived');
    expect(figures.tabFigures.get().projects).toBe('2');
  });

  it('leaves out the projects when there are none, and says "1 project"', async () => {
    const { sb, view, state, figures } = await load();
    sb.renderDefaultStatus();
    expect(view.statusBarView.get().info).toBe('0/0 sessions · 0 folders');
    expect(figures.tabFigures.get().projects).toBe('0');
    Object.assign(state.app, { cachedProjectTreeAll: { projects: [{ status: 'active' }] } });
    sb.renderDefaultStatus();
    expect(view.statusBarView.get().info).toBe('0/0 sessions · 0 folders · 1 project');
    (state.app as { cachedProjectTreeAll: unknown }).cachedProjectTreeAll = null;
    sb.renderDefaultStatus();
    expect(view.statusBarView.get().info).toBe('0/0 sessions · 0 folders');
  });
});

describe('the memory of a row', () => {
  it('starts hidden, filled by the next measurement', async () => {
    const { sb } = await load();
    const span = sb.sessionMemoryElement('s1');
    expect(span.className).toBe('session-ram');
    expect(span.dataset.sessionId).toBe('s1');
    expect(span.hidden).toBe(true);
    expect(Object.keys(sb.globals)).toEqual(['sessionMemoryElement', 'paintSessionMemory']);
  });

  it('shows the last measurement, amber from 1 GB and red from 2 GB, and makes room for it in the parent', async () => {
    const { sb, state } = await load();
    const parent = document.createElement('div');
    const span = sb.sessionMemoryElement('s1');
    parent.append(span);
    for (const [bytes, level, text] of [
      [512 * 1024 ** 2, 'low', '512 MB'],
      [GB, 'mid', '1.00 GB'],
      [3 * GB, 'high', '3.00 GB'],
    ] as const) {
      state.app.sessionMemoryById = new Map([['s1', bytes]]);
      sb.paintSessionMemory(span);
      expect(span.hidden).toBe(false);
      expect(span.className).toBe(`session-ram session-ram--${level}`);
      expect(span.textContent).toBe(text);
      expect(span.title).toBe(`Memory used by this session's processes: ${text}`);
      expect(parent.classList.contains('has-ram')).toBe(true);
    }
  });

  it('is empty again when the session has nothing running, with or without a parent', async () => {
    const { sb, state } = await load();
    const parent = document.createElement('div');
    const span = sb.sessionMemoryElement('s1');
    parent.append(span);
    state.app.sessionMemoryById = new Map([['s1', 100]]);
    sb.paintSessionMemory(span);
    state.app.sessionMemoryById = new Map();
    sb.paintSessionMemory(span);
    expect(span.hidden).toBe(true);
    expect(span.textContent).toBe('');
    expect(span.hasAttribute('title')).toBe(false);
    expect(parent.classList.contains('has-ram')).toBe(false);
    const loose = sb.sessionMemoryElement('s2');
    state.app.sessionMemoryById = new Map([['s2', 0]]);
    sb.paintSessionMemory(loose);
    expect(loose.hidden).toBe(true);
  });
});

describe('refreshResourceStatus', () => {
  const resources = (view: Awaited<ReturnType<typeof load>>['view']) => view.statusBarView.get().resources;

  function page(withStatus = true): void {
    document.body.replaceChildren();
    if (withStatus) {
      const resourcesBar = document.createElement('span');
      resourcesBar.id = 'status-bar-resources';
      document.body.append(resourcesBar);
    }
    const ram = document.createElement('span');
    ram.className = 'session-ram';
    ram.dataset.sessionId = 's1';
    document.body.append(ram);
  }

  it('does nothing while the window is hidden', async () => {
    const { sb } = await load();
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    await sb.refreshResourceStatus();
    expect(api.getProcessUsage).not.toHaveBeenCalled();
  });

  it('paints the rows and shows RAM and disk, each with its level', async () => {
    const { sb, view } = await load();
    page();
    api.getProcessUsage.mockResolvedValue(usage());
    await sb.refreshResourceStatus();
    expect(document.querySelector('.session-ram')?.textContent).toBe('3.00 GB');
    const shown = resources(view);
    expect(shown?.parts.map((part) => part.text)).toEqual(['RAM 3 / 8 / 16 GB', 'Disk 250 / 500 GB']);
    expect(shown?.parts.map((part) => part.level)).toEqual(['low', 'low']);
    expect(shown?.title).toContain('\nClick to open the Task Manager');
  });

  it('keeps only the part it has, and a plain title when the measurement says nothing', async () => {
    const { sb, view } = await load();
    page();
    api.getProcessUsage.mockResolvedValue({ owners: [], totalMemBytes: 0, disks: [] });
    await sb.refreshResourceStatus();
    expect(resources(view)).toEqual({ parts: [], title: 'Open the Task Manager' });
  });

  it('numbers the Tasks icon with the share of the memory in use, and counts the plans and the open files again', async () => {
    const { sb, figures } = await load();
    page();
    api.getProcessUsage.mockResolvedValue(usage());
    await sb.refreshResourceStatus();
    expect(figures.tabFigures.get().tasks).toBe('19%');
    expect(api.getSidebarCounts).toHaveBeenCalledOnce();
    expect(figures.tabFigures.get().plans).toBe('2');
    expect(figures.tabFigures.get().files).toBe('2');
  });

  it('paints the rows but shows no status in a window without the bar, a project window or a session window', async () => {
    const { sb, view, state } = await load();
    page(false);
    api.getProcessUsage.mockResolvedValue(usage());
    await sb.refreshResourceStatus();
    expect(document.querySelector('.session-ram')?.textContent).toBe('3.00 GB');
    expect(resources(view)).toBeNull();

    page();
    state.setProjectWindowInfo({});
    await sb.refreshResourceStatus();
    expect(resources(view)).toBeNull();
    state.setProjectWindowInfo(null);
    state.setSessionWindowInfo({ sessionId: 's' });
    await sb.refreshResourceStatus();
    expect(resources(view)).toBeNull();
    // The sidebar's counts are asked where the bar is shown only.
    expect(api.getSidebarCounts).not.toHaveBeenCalled();
  });

  it('swallows a measurement that fails', async () => {
    const { sb, view } = await load();
    page();
    api.getProcessUsage.mockRejectedValue(new Error('no usage'));
    await expect(sb.refreshResourceStatus()).resolves.toBeUndefined();
    expect(resources(view)).toBeNull();
  });
});

describe('quotaRowsFor', () => {
  it('takes the rows the API describes, else the flat session keys, else none', async () => {
    const { sb } = await load();
    expect(sb.quotaRowsFor({ limits: [{ percent: 10, label: 'Week' }], session: 50 }, 'claude')).toEqual([{ runtime: 'claude', percent: 10, label: 'Week' }]);
    expect(sb.quotaRowsFor({ limits: [], session: 50, sessionReset: 'soon' }, 'codex')).toEqual([{ runtime: 'codex', kind: 'session', label: 'Current session', percent: 50, reset: 'soon' }]);
    expect(sb.quotaRowsFor({ session: 0 }, 'codex')).toHaveLength(1);
    expect(sb.quotaRowsFor({}, 'claude')).toEqual([]);
    expect(sb.quotaRowsFor(null, 'claude')).toEqual([]);
    expect(sb.quotaRowsFor(undefined, 'claude')).toEqual([]);
  });
});

describe('refreshQuotaGauge, with one Claude account', () => {
  it('shows the bars of both CLIs', async () => {
    const { sb, view } = await load();
    api.getUsage.mockResolvedValue({ session: 40 });
    api.getCodexUsage.mockResolvedValue({ limits: [{ percent: 70, label: 'Codex week' }] });
    await sb.refreshQuotaGauge();
    const bar = view.statusBarView.get();
    expect(bar.quotaShown).toBe(true);
    expect(bar.quota?.map((group) => [group.runtime, group.rows.map((row) => row.percent)])).toEqual([
      ['claude', [40]],
      ['codex', [70]],
    ]);
  });

  it('hides the gauge, with the bars it had, when no CLI has any', async () => {
    const { sb, view } = await load();
    api.getUsage.mockRejectedValue(new Error('signed out'));
    api.getCodexUsage.mockRejectedValue(new Error('signed out'));
    await sb.refreshQuotaGauge();
    expect(view.statusBarView.get().quotaShown).toBe(false);
    expect(view.statusBarView.get().quota).toBeNull();
  });

  it('works on a desktop that cannot ask for the Codex usage, and keeps the Codex bars when only the session changed', async () => {
    const { sb, view } = await load();
    api.getUsage.mockResolvedValue({ session: 10 });
    Reflect.deleteProperty(window.api, 'getCodexUsage');
    await sb.refreshQuotaGauge();
    expect(view.statusBarView.get().quota?.map((group) => group.runtime)).toEqual(['claude']);

    api.getCodexUsage = vi.fn().mockResolvedValue({ session: 5 });
    window.api.getCodexUsage = api.getCodexUsage;
    await sb.refreshQuotaGauge();
    expect(view.statusBarView.get().quota?.map((group) => group.runtime)).toEqual(['claude', 'codex']);
    api.getCodexUsage.mockClear();
    await sb.refreshQuotaGauge({ sessionOnly: true });
    expect(api.getCodexUsage).not.toHaveBeenCalled();
    expect(view.statusBarView.get().quota?.map((group) => group.runtime)).toEqual(['claude', 'codex']);
  });

  it('drops the Codex bars when Codex reports none any more', async () => {
    const { sb, view } = await load();
    api.getUsage.mockResolvedValue({ session: 10 });
    api.getCodexUsage.mockResolvedValueOnce({ session: 5 }).mockResolvedValueOnce({});
    await sb.refreshQuotaGauge();
    await sb.refreshQuotaGauge();
    expect(view.statusBarView.get().quota?.map((group) => group.runtime)).toEqual(['claude']);
  });

  it('lets the last turn win when two answers cross', async () => {
    const { sb, view } = await load();
    let release: (value: unknown) => void = () => {};
    api.getUsage
      .mockReturnValueOnce(
        new Promise((resolve) => {
          release = resolve;
        }),
      )
      .mockResolvedValue({ session: 99 });
    api.getCodexUsage.mockResolvedValue({});
    const first = sb.refreshQuotaGauge();
    await sb.refreshQuotaGauge();
    release({ session: 1 });
    await first;
    expect(view.statusBarView.get().quota?.[0]?.rows[0]?.percent).toBe(99);
  });

  it('says when the bars were read', async () => {
    const { sb, view } = await load();
    api.getUsage.mockResolvedValue({ session: 10, readAt: new Date(2027, 0, 2, 9, 5).getTime() });
    api.getCodexUsage.mockResolvedValue({ limits: [{ percent: 3 }] });
    await sb.refreshQuotaGauge();
    expect(view.statusBarView.get().quota?.map(({ runtime, readAt }) => [runtime, readAt])).toEqual([
      ['claude', '09:05'],
      ['codex', null],
    ]);
  });

  it('says why a CLI that had bars has none any more, and nothing of one that never had any', async () => {
    const { sb, view } = await load();
    const failed = { _error: true, message: 'It did not answer in time.' };
    api.getUsage.mockResolvedValue({ session: 10 });
    api.getCodexUsage.mockResolvedValue(failed);
    await sb.refreshQuotaGauge();
    expect(view.statusBarView.get().quota?.map(({ runtime }) => runtime)).toEqual(['claude']);
    api.getUsage.mockResolvedValue(failed);
    await sb.refreshQuotaGauge();
    expect(view.statusBarView.get().quota).toEqual([{ runtime: 'claude', rows: [], readAt: null, note: 'It did not answer in time.' }]);
    expect(view.statusBarView.get().quotaShown).toBe(true);
    api.getUsage.mockResolvedValue({});
    await sb.refreshQuotaGauge();
    expect(view.statusBarView.get().quotaShown).toBe(false);
  });

  it('asks for Claude once more a minute after it failed, and Codex only with the next round', async () => {
    const { sb, view } = await load();
    vi.useFakeTimers();
    try {
      api.getUsage.mockResolvedValue({ _error: true, message: 'No limits this time.' });
      api.getCodexUsage.mockResolvedValue({});
      await sb.refreshQuotaGauge();
      await sb.refreshQuotaGauge();
      await vi.advanceTimersByTimeAsync(59_000);
      expect(api.getUsage).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(4 * 60_000);
      expect(api.getUsage).toHaveBeenCalledTimes(3);
      await sb.refreshQuotaGauge();
      api.getUsage.mockResolvedValue({ session: 10 });
      await vi.advanceTimersByTimeAsync(60_000);
      expect(view.statusBarView.get().quota?.[0]?.rows[0]?.percent).toBe(10);
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(api.getUsage).toHaveBeenCalledTimes(5);
      expect(api.getCodexUsage).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('swallows a failure outside the two requests', async () => {
    const { sb, view } = await load();
    api.getUsage.mockResolvedValue({ session: 10 });
    api.getCodexUsage.mockImplementation(() => {
      throw new Error('sync failure');
    });
    await expect(sb.refreshQuotaGauge()).resolves.toBeUndefined();
    expect(view.statusBarView.get().quota).toBeNull();
  });
});

describe('refreshQuotaGauge, with several Claude accounts', () => {
  const accountsAnswer = (extra: Record<string, unknown> = {}) => ({
    current: '/a2',
    pending: false,
    accounts: [
      { id: '/a1', label: 'one', dir: '/a1', signedIn: true },
      { id: '/a2', label: 'two', dir: '/a2dir', signedIn: true },
    ],
    ...extra,
  });

  async function severalLoaded() {
    const loaded = await load();
    loaded.accounts.claudeAccounts.set(accountsAnswer().accounts);
    api.getCodexUsage.mockResolvedValue({});
    return loaded;
  }

  it('shows the bars of the session in front, with whose they are', async () => {
    const { sb, view, state } = await severalLoaded();
    state.app.activeSessionId = 's1';
    api.getClaudeAccounts.mockResolvedValue(accountsAnswer());
    api.getUsage.mockResolvedValue({ session: 30 });
    await sb.refreshQuotaGauge();
    expect(api.getClaudeAccounts).toHaveBeenCalledWith('s1');
    expect(api.getUsage).toHaveBeenCalledWith('/a2');
    expect(view.statusBarView.get().quota?.[0]).toMatchObject({ runtime: 'claude', account: { label: 'two', dir: '/a2dir' }, note: undefined });
  });

  it('shows no bars before the account of a session that just started is known', async () => {
    const { sb, view } = await severalLoaded();
    api.getClaudeAccounts.mockResolvedValue(accountsAnswer({ pending: true }));
    await sb.refreshQuotaGauge();
    expect(api.getUsage).not.toHaveBeenCalled();
    expect(view.statusBarView.get().quotaShown).toBe(false);
  });

  it('says why there are no bars, in the words of the answer, naming the account by its id when it is unknown', async () => {
    const { sb, view } = await severalLoaded();
    api.getClaudeAccounts.mockResolvedValue(accountsAnswer({ current: '/other' }));
    api.getUsage.mockResolvedValueOnce({ _error: true, message: 'Update Claude Code to see the usage of your plan.' });
    await sb.refreshQuotaGauge();
    expect(view.statusBarView.get().quota?.[0]).toEqual({ runtime: 'claude', rows: [], readAt: null, note: 'Update Claude Code to see the usage of your plan.', account: { label: '/other', dir: '/other' } });

    api.getUsage.mockRejectedValueOnce(new Error('no main'));
    await sb.refreshQuotaGauge();
    expect(view.statusBarView.get().quota?.[0]?.note).toBe('no main');
    api.getUsage.mockResolvedValueOnce({ _error: true });
    await sb.refreshQuotaGauge();
    expect(view.statusBarView.get().quota?.[0]?.note).toBe('The usage cannot be read.');
  });

  it('shows nothing for Claude when it is switched off, and when the accounts cannot be read', async () => {
    const { sb, view } = await severalLoaded();
    api.getClaudeAccounts.mockResolvedValue(accountsAnswer());
    api.getUsage.mockResolvedValue({});
    await sb.refreshQuotaGauge();
    expect(view.statusBarView.get().quotaShown).toBe(false);
    api.getClaudeAccounts.mockRejectedValue(new Error('no main'));
    await sb.refreshQuotaGauge();
    expect(view.statusBarView.get().quotaShown).toBe(false);
  });
});
