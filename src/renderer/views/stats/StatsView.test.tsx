// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Stats view's body and window: what a load asks of window.api, what it draws, the account tabs and the refresh button.
import { act, fireEvent, render } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { ClaudeAccount, ClaudeAccountsAnswer } from '../../../../shared/src/remote/dto';
import { resetStatsCache, StatsBody, StatsWindow } from './StatsView';
import type { LoadStats } from './StatsView';
import type { Stats, Usage } from './types';
import { must } from '../../../../testing/must';

const stats: Stats = { lastComputedDate: '2025-12-30', totalSessions: 3, totalMessages: 9, dailyActivity: [{ date: '2025-12-30', messageCount: 4 }] };
const claude: Usage = { limits: [{ label: 'Current session', percent: 12, reset: 'in 3 h' }] };
const codex: Usage = { limits: [{ label: '5 h', percent: 45 }], planType: 'plus' };

interface Api {
  refreshStats: ReturnType<typeof vi.fn>;
  getStats: ReturnType<typeof vi.fn>;
  getUsage: ReturnType<typeof vi.fn>;
  getClaudeAccounts: ReturnType<typeof vi.fn<() => Promise<ClaudeAccountsAnswer | null>>> | undefined;
  getCodexUsage: ReturnType<typeof vi.fn<() => Promise<Usage>>> | undefined;
}

let api: Api;
let load: LoadStats;

const account = (id: string): ClaudeAccount => ({ id, dir: `/home/${id}/.claude`, label: id, signedIn: true });
const answer = (current: string, ids: string[]): ClaudeAccountsAnswer => ({ accounts: ids.map(account), current, pending: false });

function body() {
  return render(
    <StatsBody
      onReady={(fn) => {
        load = fn;
      }}
    />,
  );
}

/** One load, as the shell asks for it. */
async function run(options?: { keepTab?: boolean }) {
  await act(async () => {
    await load(options);
  });
}

beforeEach(() => {
  resetStatsCache();
  api = {
    refreshStats: vi.fn(() => Promise.resolve({ stats, usage: claude })),
    getStats: vi.fn(() => Promise.resolve(stats)),
    getUsage: vi.fn(() => Promise.resolve(claude)),
    getClaudeAccounts: undefined,
    getCodexUsage: vi.fn(() => Promise.resolve({})),
  };
  Object.assign(window, { api });
});

afterEach(() => {
  document.body.innerHTML = '';
});

describe('a load', () => {
  test('draws nothing before the first load', () => {
    const { container } = body();
    expect(container.innerHTML).toBe('');
  });

  test('refreshes, then draws the charts, the Claude limits and the notice', async () => {
    const { container } = body();
    await run();
    expect(api.refreshStats).toHaveBeenCalledWith();
    expect(container.querySelector('.heatmap-container')).not.toBeNull();
    expect(container.querySelector('.stats-summary')).not.toBeNull();
    expect(container.querySelector('.usage-container-claude .daily-chart-title')?.textContent).toBe('Claude Rate Limits');
    expect(container.querySelector('.usage-container-codex')).toBeNull();
    expect(container.querySelector('.stats-notice')?.textContent).toContain('2025-12-30');
    expect(container.querySelector('.stats-accounts')).toBeNull();
    expect(container.querySelector('.stats-refresh-error')).toBeNull();
  });

  test('shows the spinner while it waits', async () => {
    api.refreshStats.mockReturnValue(new Promise(() => {}));
    const { container } = body();
    await act(async () => {
      void load();
      await Promise.resolve();
    });
    expect(container.querySelector('.stats-spinner')?.textContent).toBe('Updating stats…');
  });

  test('stats without any limits draw the charts and no panel', async () => {
    api.refreshStats.mockResolvedValue({ stats, usage: {} });
    const { container } = body();
    await run();
    expect(container.querySelector('.stats-summary')).not.toBeNull();
    expect(container.querySelector('.usage-container')).toBeNull();
  });

  test('a Codex panel comes after the Claude one, when Codex has limits or an error', async () => {
    for (const usage of [codex, { _error: true, message: 'signed out' }]) {
      api.getCodexUsage?.mockResolvedValue(usage);
      const { container, unmount } = body();
      await run();
      expect([...container.querySelectorAll('.usage-container')].map((el) => el.className)).toEqual(['usage-container usage-container-claude', 'usage-container usage-container-codex']);
      expect(container.querySelector('.usage-container-codex .daily-chart-title')?.textContent).toBe('Codex Rate Limits');
      unmount();
    }
  });

  test('Codex answers with nothing to show, fails, or is not there: no Codex panel', async () => {
    const answers: (() => Promise<Usage>)[] = [() => Promise.resolve({ resetCredits: 1 }), () => Promise.reject(new Error('offline'))];
    for (const getCodexUsage of [...answers, undefined]) {
      Object.assign(api, { getCodexUsage: getCodexUsage ? vi.fn(getCodexUsage) : undefined });
      const { container, unmount } = body();
      await run();
      expect(container.querySelector('.usage-container-codex')).toBeNull();
      expect(container.querySelector('.usage-container-claude')).not.toBeNull();
      unmount();
    }
  });

  test('a null answer from the refresh draws what is left: nothing', async () => {
    api.refreshStats.mockResolvedValue(null);
    const { container } = body();
    await run();
    expect(container.querySelector('.plans-empty')?.textContent).toBe('No stats data found. Run some sessions first.');
  });

  test('with no stats and no usage the view says so, or says why the refresh failed', async () => {
    api.refreshStats.mockResolvedValue({ stats: null, usage: {}, statsError: 'No CLI.' });
    const { container } = body();
    await run();
    expect(container.querySelector('.stats-refresh-error')?.textContent).toBe('Stats refresh failed. No CLI.');
    expect(container.querySelector('.plans-empty')).toBeNull();
  });

  test('a refresh that failed with stats on hand shows them, marked as cached', async () => {
    api.refreshStats.mockResolvedValue({ stats, usage: claude, statsError: 'Timed out.' });
    const { container } = body();
    await run();
    expect(container.querySelector('.stats-refresh-error')?.textContent).toBe('Stats refresh failed. Timed out. Showing cached data.');
    expect(container.querySelector('.stats-summary')).not.toBeNull();
  });

  test('an error with only the limits to show has no "cached data" note and no charts', async () => {
    api.refreshStats.mockResolvedValue({ stats: null, usage: claude, statsError: 'Timed out.' });
    const { container } = body();
    await run();
    expect(container.querySelector('.stats-refresh-error')?.textContent).toBe('Stats refresh failed. Timed out.');
    expect(container.querySelector('.heatmap-container')).toBeNull();
    expect(container.querySelector('.stats-notice')).toBeNull();
    expect(container.querySelector('.usage-container-claude')).not.toBeNull();
  });

  test('a refresh that throws falls back to the stats on disk and the last limits seen', async () => {
    const first = body();
    await run();
    first.unmount();
    api.refreshStats.mockRejectedValue(new Error('pty died'));
    const { container } = body();
    await run();
    expect(api.getStats).toHaveBeenCalledWith();
    expect(container.querySelector('.stats-refresh-error')?.textContent).toBe('Stats refresh failed. Could not refresh stats. Showing cached data.');
    expect(container.querySelector('.usage-container-claude')).not.toBeNull();
  });

  test('a refresh that throws with nothing cached and no stats on disk leaves an empty view with the error', async () => {
    api.refreshStats.mockRejectedValue(new Error('pty died'));
    api.getStats.mockRejectedValue(new Error('no file'));
    const { container } = body();
    await run();
    expect(container.querySelector('.stats-refresh-error')?.textContent).toBe('Stats refresh failed. Could not refresh stats.');
  });

  test('the last load wins: an answer for an earlier load is dropped', async () => {
    let finish: (value: unknown) => void = () => {};
    api.refreshStats.mockReturnValueOnce(
      new Promise((done) => {
        finish = done;
      }),
    );
    api.refreshStats.mockResolvedValueOnce({ stats: null, usage: {}, statsError: 'second' });
    const { container } = body();
    let slow = Promise.resolve();
    await act(async () => {
      slow = load();
      await Promise.resolve();
    });
    await run();
    await act(async () => {
      finish({ stats, usage: claude });
      await slow;
    });
    expect(container.querySelector('.stats-refresh-error')?.textContent).toBe('Stats refresh failed. second');
    expect(container.querySelector('.heatmap-container')).toBeNull();
  });
});

describe('the Claude accounts', () => {
  beforeEach(() => {
    api.getClaudeAccounts = vi.fn(() => Promise.resolve(answer('b', ['a', 'b'])));
  });

  test('one tab for each account when there are two or more, the current one loaded', async () => {
    const { container } = body();
    await run();
    const tabs = [...container.querySelectorAll('.stats-account-tab')];
    expect(tabs.map((tab) => [tab.textContent, tab.className, tab.getAttribute('aria-selected'), tab.getAttribute('title')])).toEqual([
      ['a', 'stats-account-tab', 'false', '/home/a/.claude'],
      ['b', 'stats-account-tab active', 'true', '/home/b/.claude'],
    ]);
    expect(api.refreshStats).toHaveBeenCalledWith('b');
  });

  test('a computer with one account, a null answer or no way to ask has no tabs', async () => {
    for (const getClaudeAccounts of [() => Promise.resolve(answer('a', ['a'])), () => Promise.resolve(null), () => Promise.reject(new Error('no')), undefined]) {
      api.getClaudeAccounts = getClaudeAccounts ? vi.fn(getClaudeAccounts) : undefined;
      const { container, unmount } = body();
      await run();
      expect(container.querySelector('.stats-accounts')).toBeNull();
      expect(api.refreshStats).toHaveBeenLastCalledWith();
      unmount();
    }
  });

  test('the loading view keeps the tabs', async () => {
    const { container } = body();
    await run();
    api.refreshStats.mockReturnValue(new Promise(() => {}));
    await act(async () => {
      void load();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(container.querySelector('.stats-accounts')).not.toBeNull();
    expect(container.querySelector('.stats-spinner')).not.toBeNull();
  });

  test('a tab not seen yet is loaded, one seen before comes back as it was, and the tab on show asks nothing', async () => {
    const { container } = body();
    await run();
    const tab = (name: string) => must([...container.querySelectorAll<HTMLElement>('.stats-account-tab')].find((el) => el.textContent === name));
    fireEvent.click(tab('b'));
    expect(api.refreshStats).toHaveBeenCalledTimes(1);
    api.refreshStats.mockResolvedValueOnce({ stats: null, usage: {}, statsError: 'account a' });
    await act(async () => {
      fireEvent.click(tab('a'));
      await Promise.resolve();
    });
    await vi.waitFor(() => {
      expect(container.querySelector('.stats-refresh-error')?.textContent).toBe('Stats refresh failed. account a');
    });
    expect(api.refreshStats).toHaveBeenLastCalledWith('a');
    expect(tab('a').getAttribute('aria-selected')).toBe('true');
    act(() => {
      fireEvent.click(tab('b'));
    });
    expect(api.refreshStats).toHaveBeenCalledTimes(2);
    expect(container.querySelector('.stats-summary')).not.toBeNull();
    expect(tab('b').getAttribute('aria-selected')).toBe('true');
  });

  test('a reload keeps the tab on show when asked to and it is still there, else the current one opens', async () => {
    const { container } = body();
    await run();
    api.refreshStats.mockResolvedValue({ stats: null, usage: {}, statsError: 'x' });
    await act(async () => {
      fireEvent.click(container.querySelectorAll<HTMLElement>('.stats-account-tab').item(0));
      await Promise.resolve();
    });
    await vi.waitFor(() => {
      expect(api.refreshStats).toHaveBeenLastCalledWith('a');
    });
    await run({ keepTab: true });
    expect(api.refreshStats).toHaveBeenLastCalledWith('a');
    await run({ keepTab: false });
    expect(api.refreshStats).toHaveBeenLastCalledWith('b');
    api.getClaudeAccounts = vi.fn(() => Promise.resolve(answer('b', ['b', 'c'])));
    await run({ keepTab: true });
    expect(api.refreshStats).toHaveBeenLastCalledWith('b');
  });

  test("the refresh of a panel with an account asks for that account's limits", async () => {
    const { container } = body();
    await run();
    act(() => {
      fireEvent.click(must(container.querySelector<HTMLElement>('.usage-container-claude .usage-refresh-btn')));
    });
    await vi.waitFor(() => {
      expect(api.getUsage).toHaveBeenCalledWith('b', true);
    });
  });
});

describe("a panel's refresh", () => {
  test('draws the Claude panel again with what came back, last among the panels', async () => {
    api.getCodexUsage?.mockResolvedValue(codex);
    const { container } = body();
    await run();
    api.getUsage.mockResolvedValue({ limits: [{ label: 'Current session', percent: 90 }] });
    act(() => {
      fireEvent.click(must(container.querySelector<HTMLElement>('.usage-container-claude .usage-refresh-btn')));
    });
    await vi.waitFor(() => {
      expect(container.querySelector('.usage-container-claude .usage-card-pct')?.textContent).toBe('90%');
    });
    expect(api.getUsage).toHaveBeenCalledWith(undefined, true);
    expect([...container.querySelectorAll('.usage-container')].map((el) => el.className.split(' ')[1])).toEqual(['usage-container-codex', 'usage-container-claude']);
  });

  test('the Codex panel asks Codex again, and the answers are kept for a load that fails', async () => {
    api.getCodexUsage?.mockResolvedValue(codex);
    const { container } = body();
    await run();
    api.getCodexUsage?.mockResolvedValue({ limits: [{ label: '5 h', percent: 7 }] });
    act(() => {
      fireEvent.click(must(container.querySelector<HTMLElement>('.usage-container-codex .usage-refresh-btn')));
    });
    await vi.waitFor(() => {
      expect(container.querySelector('.usage-container-codex .usage-card-pct')?.textContent).toBe('7%');
    });
    expect(api.getCodexUsage).toHaveBeenLastCalledWith(true);
  });
});

describe('StatsWindow', () => {
  function windowPage() {
    document.body.innerHTML = '<button id="stats-window-refresh"></button>';
    return render(<StatsWindow />, { container: document.body.appendChild(document.createElement('div')) });
  }

  test('loads at once, and the refresh button loads again while it spins', async () => {
    windowPage();
    const button = must(document.getElementById('stats-window-refresh'));
    await vi.waitFor(() => {
      expect(api.refreshStats).toHaveBeenCalledTimes(1);
    });
    await vi.waitFor(() => {
      expect(button.classList.contains('spinning')).toBe(false);
    });
    let finish: (value: unknown) => void = () => {};
    api.refreshStats.mockReturnValueOnce(
      new Promise((done) => {
        finish = done;
      }),
    );
    await act(async () => {
      button.click();
      await Promise.resolve();
    });
    expect(button.classList.contains('spinning')).toBe(true);
    await act(async () => {
      button.click();
      await Promise.resolve();
    });
    expect(api.refreshStats).toHaveBeenCalledTimes(2);
    await act(async () => {
      finish({ stats, usage: claude });
      await Promise.resolve();
    });
    await vi.waitFor(() => {
      expect(button.classList.contains('spinning')).toBe(false);
    });
  });

  test('a body that reports itself ready twice loads once', async () => {
    document.body.innerHTML = '<button id="stats-window-refresh"></button>';
    render(
      <StrictMode>
        <StatsWindow />
      </StrictMode>,
    );
    await vi.waitFor(() => {
      expect(api.refreshStats).toHaveBeenCalledTimes(1);
    });
  });

  test('a page without the button still loads', async () => {
    render(<StatsWindow />);
    await vi.waitFor(() => {
      expect(api.refreshStats).toHaveBeenCalledTimes(1);
    });
  });

  test('the button stops listening when the window goes', async () => {
    const { unmount } = windowPage();
    await vi.waitFor(() => {
      expect(api.refreshStats).toHaveBeenCalledTimes(1);
    });
    const button = must(document.getElementById('stats-window-refresh'));
    unmount();
    button.click();
    expect(api.refreshStats).toHaveBeenCalledTimes(1);
  });
});
