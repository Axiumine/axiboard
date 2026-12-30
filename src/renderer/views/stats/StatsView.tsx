// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Stats view in React: what stats-view.js draws into #stats-viewer-body
// (the activity heatmap, the last 30 days, the summary cards, one rate-limit
// panel per CLI and the cache notice), and StatsWindow, what stats-window.js
// does in stats.html (a first load, the refresh button). Same DOM, classes,
// text and window.api calls as the legacy view: its goldens
// (testing/golden/r1/__goldens__/stats-*.json) pin it.
import * as React from 'react';
import { Heatmap, DailyBarChart, StatsSummary, StatsNotice, dailyCounts } from './StatsCharts';
import { UsageSection } from './UsageSection';
import type { ClaudeAccount, ClaudeAccountsAnswer } from '../../../../shared/src/remote/dto';
import { narrowed } from '../../../common/narrow';
import { present } from '../../../common/present';
import { fieldsIn } from '../../../common/unknown-values';
import type { Stats, Usage } from './types';

type RefreshResult = { stats?: Stats | null; statsError?: string; usage?: Usage } | null | undefined;

interface StatsApi {
  refreshStats(account?: string): Promise<RefreshResult>;
  getStats(account?: string): Promise<Stats | null>;
  getUsage(account?: string, force?: boolean): Promise<Usage>;
  getClaudeAccounts?: () => Promise<ClaudeAccountsAnswer | null | undefined>;
  getCodexUsage?: () => Promise<Usage>;
}

/** window.api, read when called (tests and the preload set it). */
const api = (): StatsApi => window.api;

/** Whether this window's api gives Codex's usage. */
const givesCodex = (held: unknown): held is Required<Pick<StatsApi, 'getCodexUsage'>> => typeof fieldsIn(held).getCodexUsage === 'function';

// The last answers, as stats-view.js keeps them for the page's life.
let cachedUsage: Usage | null = null;
let cachedCodexUsage: Usage | null = null;

/** Forgets the cached answers (a new page, or a test). */
export function resetStatsCache(): void {
  cachedUsage = null;
  cachedCodexUsage = null;
}

export type Panel = {
  runtime: 'claude' | 'codex';
  title: string;
  usage: Usage;
  refetch: () => Promise<Usage>;
  /** Bumped each time the panel is drawn again, as the legacy view replaces its element. */
  version: number;
};

type View = { kind: 'idle' } | { kind: 'loading' } | { kind: 'empty'; statsError?: string | undefined } | { kind: 'done'; stats: Stats | null | undefined; statsError?: string | undefined; dailyMap: Record<string, number> };

/** What a tab shows: one Claude account's, kept while the page lives so that going back to it asks nothing. */
type Drawn = { view: View; panels: Panel[] };

const keys = (value: object) => Object.keys(value);

/** One tab for each Claude account (its folder), when the computer has more than one. */
function AccountTabs({ accounts, shown, onShow }: { accounts: ClaudeAccount[]; shown: string | null; onShow: (id: string) => void }): React.ReactElement {
  return (
    <div className="stats-accounts" role="tablist" aria-label="Claude account">
      {accounts.map((account) => (
        <button key={account.id} type="button" role="tab" aria-selected={account.id === shown} title={account.dir} className={`stats-account-tab${account.id === shown ? ' active' : ''}`} onClick={() => onShow(account.id)}>
          {account.label}
        </button>
      ))}
    </div>
  );
}

/** Loads the Stats; `keepTab` reads the account on show again, else the tab of the session in front opens. */
export type LoadStats = (options?: { keepTab?: boolean }) => Promise<void>;

/** What one account's refresh gave: what could be read, and why the rest could not. */
type Read = { stats: Stats | null | undefined; usage: Usage; statsError: string | undefined; codexUsage: Usage };

const askCodex = (): Promise<Usage> =>
  Promise.resolve(api().getCodexUsage?.()).then(
    (codex) => codex ?? {},
    () => ({}),
  );

async function readAccount(args: [] | [string]): Promise<Read> {
  let stats: Stats | null | undefined;
  let usage: Usage;
  let statsError: string | undefined;
  const codexPromise = askCodex();

  try {
    const result = await api().refreshStats(...args);
    stats = result?.stats;
    statsError = result?.statsError;
    usage = result?.usage || {};
    cachedUsage = usage;
  } catch {
    stats = await api()
      .getStats(...args)
      .catch(() => null);
    usage = cachedUsage || {};
    statsError = 'Could not refresh stats.';
  }

  let codexUsage: Usage = {};
  try {
    codexUsage = await codexPromise;
  } catch {
    /* as the legacy view */
  }
  if (codexUsage && keys(codexUsage).length) cachedCodexUsage = codexUsage;
  void cachedCodexUsage;
  return { stats, usage, statsError, codexUsage };
}

/** The rate-limit panels of what was read: one for each CLI that answered. */
function panelsOf(account: string | null, usage: Usage, codexUsage: Usage): Panel[] {
  const next: Panel[] = [];
  if (keys(usage).length) {
    next.push({ runtime: 'claude', title: 'Claude Rate Limits', usage, refetch: () => (account ? api().getUsage(account, true) : api().getUsage()), version: 0 });
  }
  if (codexUsage && (codexUsage.limits?.length || codexUsage._error || codexUsage._rateLimited)) {
    next.push({ runtime: 'codex', title: 'Codex Rate Limits', usage: codexUsage, refetch: () => narrowed(api(), givesCodex, 'a Codex usage').getCodexUsage(), version: 0 });
  }
  return next;
}

/** What a load draws into. */
type Screen = Readonly<{
  turn: React.RefObject<number>; // the last load wins: a tab may change while one runs
  shownRef: React.RefObject<string | null>;
  setShown: (account: string | null) => void;
  setView: (view: View) => void;
  setPanels: (panels: Panel[]) => void;
}>;

async function loadInto({ turn, shownRef, setShown, setView, setPanels }: Screen, account: string | null): Promise<void> {
  const mine = ++turn.current;
  shownRef.current = account;
  setShown(account);
  const args: [] | [string] = account ? [account] : [];
  setView({ kind: 'loading' });
  setPanels([]);

  const { stats, usage, statsError, codexUsage } = await readAccount(args);
  if (mine !== turn.current) return;

  if (!stats && !keys(usage).length && !keys(codexUsage).length) {
    setView({ kind: 'empty', statsError });
    return;
  }

  setPanels(panelsOf(account, usage, codexUsage));
  setView({ kind: 'done', stats, statsError, dailyMap: stats ? dailyCounts(stats) : {} });
}

/** The tabs of the accounts, the one on show, and what is drawn for it. */
function useStatsTabs() {
  const [view, setView] = React.useState<View>({ kind: 'idle' });
  const [panels, setPanels] = React.useState<Panel[]>([]);
  const [accounts, setAccounts] = React.useState<ClaudeAccount[]>([]);
  const [shown, setShown] = React.useState<string | null>(null);
  const shownRef = React.useRef<string | null>(null);
  const drawn = React.useRef(new Map<string, Drawn>());
  const turn = React.useRef(0);

  // A panel's refresh draws it again in place of the old one, just before the
  // notice: last among the panels.
  const replacePanel = React.useCallback((panel: Panel, usage: Usage) => {
    setPanels((list) => [...list.filter((p) => p.runtime !== panel.runtime), { ...panel, usage, version: panel.version + 1 }]);
  }, []);

  const loadAccount = React.useCallback((account: string | null) => loadInto({ turn, shownRef, setShown, setView, setPanels }, account), []);

  const load = React.useCallback<LoadStats>(
    async ({ keepTab = false } = {}) => {
      const answer = await api()
        .getClaudeAccounts?.()
        .catch(() => null);
      const list = answer && answer.accounts.length > 1 ? answer.accounts : [];
      setAccounts(list);
      const kept = keepTab && list.some((account) => account.id === shownRef.current) ? shownRef.current : null;
      await loadAccount(list.length ? (kept ?? present(answer, 'accounts').current) : null);
    },
    [loadAccount],
  );

  // What a tab drew is kept, to show it again as it was.
  React.useEffect(() => {
    if (shown && (view.kind === 'done' || view.kind === 'empty')) drawn.current.set(shown, { view, panels });
  }, [shown, view, panels]);
  const showAccount = (id: string): void => {
    if (id === shownRef.current) return;
    const before = drawn.current.get(id);
    if (!before) {
      void loadAccount(id);
      return;
    }
    turn.current++;
    shownRef.current = id;
    setShown(id);
    setView(before.view);
    setPanels(before.panels);
  };

  return { view, panels, accounts, shown, load, showAccount, replacePanel };
}

/** Why the refresh failed, when it did. */
function refreshError(view: Readonly<Extract<View, { kind: 'empty' | 'done' }>>): React.ReactElement | null {
  return view.statsError ? <div className="stats-refresh-error" role="status">{`Stats refresh failed. ${view.statsError}${view.kind === 'done' && view.stats ? ' Showing cached data.' : ''}`}</div> : null;
}

const SPINNER = (
  <div className="stats-spinner">
    <div className="stats-spinner-icon"></div>
    <span>{'Updating stats…'}</span>
  </div>
);

/**
 * The body of the Stats view. `onReady` receives `load`, what loadStats() is
 * in the legacy view: it clears the body, shows the spinner, refreshes and draws.
 * With more than one Claude account there is a tab for each, and only the one
 * on show is read: every refresh starts a Claude process.
 */
export function StatsBody({ onReady }: { onReady?: (load: LoadStats) => void }): React.ReactElement | null {
  const { view, panels, accounts, shown, load, showAccount, replacePanel } = useStatsTabs();

  // A layout effect: an island mounted with { sync: true } has `load` when the mount returns.
  React.useLayoutEffect(() => {
    onReady?.(load);
  }, [onReady, load]);

  const onFresh = React.useCallback(
    (panel: Panel, fresh: Usage) => {
      if (panel.runtime === 'codex') cachedCodexUsage = fresh;
      else cachedUsage = fresh;
      replacePanel(panel, fresh);
    },
    [replacePanel],
  );

  if (view.kind === 'idle') return null;
  const tabs = accounts.length ? <AccountTabs accounts={accounts} shown={shown} onShow={showAccount} /> : null;
  if (view.kind === 'loading') {
    return (
      <>
        {tabs}
        {SPINNER}
      </>
    );
  }
  const error = refreshError(view);
  if (view.kind === 'empty') {
    return (
      <>
        {tabs}
        {error || <div className="plans-empty">No stats data found. Run some sessions first.</div>}
      </>
    );
  }
  const { stats, dailyMap } = view;
  return (
    <>
      {tabs}
      {error}
      {stats ? <StatsCharts stats={stats} dailyMap={dailyMap} /> : null}
      {panels.map((panel) => (
        <UsageSection key={`${shown || ''}${panel.runtime}:${panel.version}`} panel={panel} onFresh={onFresh} />
      ))}
      {stats ? <StatsNotice stats={stats} /> : null}
    </>
  );
}

/** The heatmap, the bar chart and the summary, drawn once per load (they read the clock). */
const StatsCharts = React.memo(function StatsCharts({ stats, dailyMap }: { stats: Stats; dailyMap: Record<string, number> }) {
  return (
    <>
      <Heatmap counts={dailyMap} />
      <DailyBarChart stats={stats} />
      <StatsSummary stats={stats} dailyMap={dailyMap} />
    </>
  );
});

/**
 * stats.html: the body, a first load, and the refresh button of the page's
 * header (outside the React tree), spinning while a load runs.
 */
export function StatsWindow(): React.ReactElement {
  const loading = React.useRef(false);
  const loadRef = React.useRef<LoadStats | null>(null);

  const reload = React.useCallback(async () => {
    const refresh = document.getElementById('stats-window-refresh');
    if (loading.current || !loadRef.current) return;
    loading.current = true;
    refresh?.classList.add('spinning');
    try {
      await loadRef.current({ keepTab: true });
    } finally {
      loading.current = false;
      refresh?.classList.remove('spinning');
    }
  }, []);

  const onReady = React.useCallback(
    (load: LoadStats) => {
      const first = !loadRef.current;
      loadRef.current = load;
      if (first) void reload();
    },
    [reload],
  );

  React.useEffect(() => {
    const refresh = document.getElementById('stats-window-refresh');
    const onClick = () => {
      void reload();
    };
    refresh?.addEventListener('click', onClick);
    return () => refresh?.removeEventListener('click', onClick);
  }, [reload]);

  return <StatsBody onReady={onReady} />;
}
