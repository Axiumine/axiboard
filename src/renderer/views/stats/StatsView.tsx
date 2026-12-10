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
import type { Stats, Usage } from './types';

type RefreshResult = { stats?: Stats | null; statsError?: string; usage?: Usage } | null | undefined;

interface StatsApi {
  refreshStats(): Promise<RefreshResult>;
  getStats(): Promise<Stats | null>;
  getUsage(): Promise<Usage>;
  getCodexUsage?: () => Promise<Usage>;
}

/** window.api, read when called (tests and the preload set it). */
const api = (): StatsApi => (window as unknown as { api: StatsApi }).api;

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

type View =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'empty'; statsError?: string }
  | { kind: 'done'; stats: Stats | null | undefined; statsError?: string; dailyMap: Record<string, number> };

const keys = (value: unknown) => Object.keys((value as object) || {});

/**
 * The body of the Stats view. `onReady` receives `load`, what loadStats() is
 * in the legacy view: it clears the body, shows the spinner, refreshes and draws.
 */
export function StatsBody({ onReady }: { onReady?: (load: () => Promise<void>) => void }): React.ReactElement | null {
  const [view, setView] = React.useState<View>({ kind: 'idle' });
  const [panels, setPanels] = React.useState<Panel[]>([]);

  // A panel's refresh draws it again in place of the old one, just before the
  // notice: last among the panels.
  const replacePanel = React.useCallback((panel: Panel, usage: Usage) => {
    setPanels(list => [...list.filter(p => p.runtime !== panel.runtime), { ...panel, usage, version: panel.version + 1 }]);
  }, []);

  const load = React.useCallback(async () => {
    setView({ kind: 'loading' });
    setPanels([]);

    let stats: Stats | null | undefined;
    let usage: Usage;
    let statsError: string | undefined;
    const codexPromise = (api().getCodexUsage?.() ?? Promise.resolve({} as Usage)).catch(() => ({} as Usage));

    try {
      const result = await api().refreshStats();
      stats = result?.stats;
      statsError = result?.statsError;
      usage = result?.usage || {};
      cachedUsage = usage;
    } catch {
      stats = await api().getStats().catch(() => null);
      usage = cachedUsage || {};
      statsError = 'Could not refresh stats.';
    }

    let codexUsage: Usage = {};
    try { codexUsage = await codexPromise; } catch { /* as the legacy view */ }
    if (codexUsage && keys(codexUsage).length) cachedCodexUsage = codexUsage;
    void cachedCodexUsage;

    if (!stats && !keys(usage).length && !keys(codexUsage).length) {
      setView({ kind: 'empty', statsError });
      return;
    }

    const next: Panel[] = [];
    if (keys(usage).length) {
      next.push({ runtime: 'claude', title: 'Claude Rate Limits', usage, refetch: () => api().getUsage(), version: 0 });
    }
    if (codexUsage && (codexUsage.limits?.length || codexUsage._error || codexUsage._rateLimited)) {
      next.push({ runtime: 'codex', title: 'Codex Rate Limits', usage: codexUsage, refetch: () => api().getCodexUsage!(), version: 0 });
    }
    setPanels(next);
    setView({ kind: 'done', stats, statsError, dailyMap: stats ? dailyCounts(stats) : {} });
  }, []);

  // A layout effect: an island mounted with { sync: true } has `load` when the mount returns.
  React.useLayoutEffect(() => { onReady?.(load); }, [onReady, load]);

  const onFresh = React.useCallback((panel: Panel, fresh: Usage) => {
    if (panel.runtime === 'codex') cachedCodexUsage = fresh; else cachedUsage = fresh;
    replacePanel(panel, fresh);
  }, [replacePanel]);

  if (view.kind === 'idle') return null;
  if (view.kind === 'loading') {
    return (
      <div className="stats-spinner"><div className="stats-spinner-icon"></div><span>{'Updating stats…'}</span></div>
    );
  }
  const error = view.statsError
    ? <div className="stats-refresh-error" role="status">{`Stats refresh failed. ${view.statsError}${view.kind === 'done' && view.stats ? ' Showing cached data.' : ''}`}</div>
    : null;
  if (view.kind === 'empty') {
    return error || <div className="plans-empty">No stats data found. Run some sessions first.</div>;
  }
  const { stats, dailyMap } = view;
  return (
    <>
      {error}
      {stats ? <StatsCharts stats={stats} dailyMap={dailyMap} /> : null}
      {panels.map(panel => (
        <UsageSection key={`${panel.runtime}:${panel.version}`} panel={panel} onFresh={onFresh} />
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
  const loadRef = React.useRef<(() => Promise<void>) | null>(null);

  const reload = React.useCallback(async () => {
    const refresh = document.getElementById('stats-window-refresh');
    if (loading.current || !loadRef.current) return;
    loading.current = true;
    refresh?.classList.add('spinning');
    try { await loadRef.current(); } finally {
      loading.current = false;
      refresh?.classList.remove('spinning');
    }
  }, []);

  const onReady = React.useCallback((load: () => Promise<void>) => {
    const first = !loadRef.current;
    loadRef.current = load;
    if (first) void reload();
  }, [reload]);

  React.useEffect(() => {
    const refresh = document.getElementById('stats-window-refresh');
    const onClick = () => { void reload(); };
    refresh?.addEventListener('click', onClick);
    return () => refresh?.removeEventListener('click', onClick);
  }, [reload]);

  return <StatsBody onReady={onReady} />;
}
