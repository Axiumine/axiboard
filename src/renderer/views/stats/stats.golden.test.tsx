// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Stats (stats-view.js, stats.html with stats-window.js) against its React
// rewrite: the same canned window.api gives the same #stats-viewer-body, the
// same refresh-button state and the same api calls, at load and after each
// interaction. Goldens: testing/golden/r1/__goldens__/stats-*.json, captured
// from the legacy view before it was deleted (git history has the capture).
// Run: npx vitest run src/renderer/views/stats/stats.golden.test.tsx
/// <reference types="node" />
process.env.TZ = 'UTC';

import { test } from 'vitest';
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import type { ReactElement } from 'react';
import { invoke } from '../../../../testing/git-graph/kit';
import { must } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';

const require = createRequire(import.meta.url);
/** The golden harness (CommonJS, untyped), as far as this test uses it. */
interface Harness {
  missingDeps(): string;
  matchGolden(name: string, value: unknown, options: { dir: string }): unknown;
  loadLegacy(options: object): Promise<object>;
  renderReact(element: ReactElement, options: object): Promise<MainView & { unmount(): Promise<void> }>;
  legacyPageHtml(page: string): string;
}
const golden = unchecked<Harness>(require('../../../../testing/golden/index.js'));

const GOLDENS = path.join(import.meta.dirname, '../../../../testing/golden/r1/__goldens__');
const missing: string = golden.missingDeps();
const skip = !!missing;
const TIMEOUT = 60_000;

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 0, 1, 15, 30);
const dateOf = (daysAgo: number) => new Date(NOW - daysAgo * DAY).toISOString().slice(0, 10);

const typicalStats = {
  lastComputedDate: dateOf(1),
  totalSessions: 42,
  totalMessages: 10,
  dailyActivity: [0, 1, 2, 4, 5, 9, 20, 33, 60, 200, 380].map((ago, i) => ({
    date: dateOf(ago),
    messageCount: ((i * 7) % 23) + 1,
    toolCallCount: i * 3,
  })),
  dailyModelTokens: [0, 1, 2, 5, 9, 20, 29, 31].map((ago, i) => ({
    date: dateOf(ago),
    tokensByModel: { 'claude-opus-4-20250514': 900 * (i + 1) ** 3, 'claude-sonnet-4': 120 * i },
  })),
  modelUsage: {
    'claude-opus-4-20250514': { inputTokens: 1500, outputTokens: 700 },
    'claude-sonnet-4-5': { inputTokens: 120, outputTokens: 30 },
  },
};

/** The three shapes a day of the activity can have, in turn. */
const DAY_SHAPES = [(i: number) => ({ messages: 1000 * i }), (i: number) => 5000 + i, (i: number) => ({ count: 12 * i })];
const activityOf = (i: number) => must(DAY_SHAPES[i % 3])(i);

const largeStats = {
  totalMessages: 2_500_000,
  dailyActivity: Object.fromEntries([0, 3, 4, 6, 30, 31, 32, 33, 34, 35, 36].map((ago, i) => [dateOf(ago), activityOf(i)])),
  modelUsage: {
    'claude-opus-4-1-20250805': { inputTokens: 2_100_000_000, outputTokens: 400_000_000 },
    'claude-haiku-4': { inputTokens: 3_400_000, outputTokens: 0 },
    'gpt-x': null,
  },
};

const claudeLimits = {
  limits: [
    { label: 'Current session', percent: 12, reset: 'in 3 h' },
    { label: 'Week (all models)', percent: 81, reset: 'Mon 9:00' },
    { label: 'Week (Fable)', percent: 0 },
  ],
};
const codexLimits = {
  limits: [
    { label: '5 h', percent: 45, reset: 'at 18:00' },
    { label: 'Week', percent: 100 },
  ],
  planType: 'plus',
  credits: { unlimited: false, balance: '12.50' },
  resetCredits: 1,
};

type Results = Record<string, unknown>;
const ok = (value: unknown) => () => Promise.resolve(value);
const fail = (message: string) => () => Promise.reject(new Error(message));

export const SCENARIOS: Record<string, Results> = {
  empty: { refreshStats: ok({ stats: null, usage: {} }), getCodexUsage: ok({}) },
  typical: {
    refreshStats: ok({ stats: typicalStats, usage: claudeLimits }),
    getCodexUsage: ok(codexLimits),
  },
  large: {
    refreshStats: ok({
      stats: largeStats,
      usage: { session: 85, sessionReset: 'in 1 h', weekAll: 99, weekSonnet: null, weekOpus: 3, weekOpusReset: 'Fri' },
    }),
    getCodexUsage: ok({ limits: [], resetCredits: 2, credits: { balance: '0' } }),
  },
  failed: {
    refreshStats: fail('pty died'),
    getStats: ok(typicalStats),
    getCodexUsage: ok({ _error: true, message: 'Codex is signed out.' }),
  },
  limited: {
    refreshStats: ok({ stats: null, statsError: 'Timed out.', usage: { _rateLimited: true, retryAfterSeconds: 90 } }),
    getCodexUsage: ok({ _rateLimited: true }),
  },
  pending: { refreshStats: () => new Promise(() => {}), getCodexUsage: ok({}) },
  nothing: { refreshStats: ok({ stats: null, statsError: 'No CLI.', usage: {} }), getCodexUsage: fail('offline') },
};

const TOOL_WINDOW = new Set(['getWindowOnTop', 'setWindowOnTop']);

export interface View {
  document: Document;
  fake: { take(): { method: string; args: unknown[] }[]; setResult(method: string, result: unknown): void };
  html(selector?: string): string;
  click(selector: string): Promise<unknown>;
  tick(ms: number): Promise<void>;
  settle(): Promise<void>;
}

/** What a golden holds: the body, the refresh button's state and the calls (the pin's are tool-window.js's). */
export function shot(view: View) {
  return {
    html: view.html('#stats-viewer-body'),
    spinning: must(view.document.getElementById('stats-window-refresh')).classList.contains('spinning'),
    calls: view.fake.take().filter((call) => !TOOL_WINDOW.has(call.method)),
  };
}

/** The steps every scenario takes: load, then the buttons. */
export async function scenario(view: View, name: string) {
  const out: Record<string, unknown> = { loaded: shot(view) };
  if (name === 'typical') {
    view.fake.setResult('getUsage', ok({ limits: [{ label: 'Current session', percent: 50, reset: 'soon' }] }));
    await view.click('.usage-container-claude .usage-refresh-btn');
    out.claudeRefreshed = shot(view);
    view.fake.setResult('getCodexUsage', ok({ limits: [{ label: '5 h', percent: 5 }] }));
    await view.click('.usage-container-codex .usage-refresh-btn');
    out.codexRefreshed = shot(view);
    view.fake.setResult('getUsage', ok({}));
    await view.click('.usage-container-claude .usage-refresh-btn');
    out.claudeRefreshEmpty = shot(view);
    view.fake.setResult('refreshStats', ok({ stats: null, usage: {} }));
    view.fake.setResult('getCodexUsage', ok({}));
    await view.click('#stats-window-refresh');
    out.reloaded = shot(view);
  }
  if (name === 'failed') {
    await view.click('#stats-window-refresh');
    out.reloaded = shot(view);
  }
  return out;
}

const reactEntry = path.join(import.meta.dirname, 'StatsView.tsx');
for (const name of Object.keys(SCENARIOS)) {
  test(`stats React equals legacy: ${name}`, { skip: skip || !fs.existsSync(reactEntry), timeout: TIMEOUT }, async () => {
    const { renderStatsWindow } = await import('../../../../testing/page-names/views/stats/StatsView');
    const react = await renderStatsWindow(golden, { results: SCENARIOS[name], time: NOW });
    const out = await scenario(react, name);
    await react.unmount();
    golden.matchGolden(`stats-${name}`, out, { dir: GOLDENS });
  });
}

// ---- In the main window (index.html): the shell calls loadStats() when the tab shows. ----

interface MainView extends View {
  window: Record<string, unknown>;
  run(fn: (win: Record<string, unknown>) => unknown): Promise<unknown>;
}

async function mainScenario(view: MainView) {
  const out: Record<string, unknown> = { before: { html: view.html('#stats-viewer-body'), calls: view.fake.take() } };
  await view.run((win) => invoke(win, 'loadStats'));
  out.loaded = { html: view.html('#stats-viewer-body'), calls: view.fake.take() };
  view.fake.setResult('refreshStats', fail('gone'));
  view.fake.setResult('getStats', ok(null));
  await view.run((win) => invoke(win, 'loadStats'));
  out.reloadedFailing = { html: view.html('#stats-viewer-body'), calls: view.fake.take() };
  return out;
}

const MAIN = { page: 'index', scripts: ['session-config.js', 'utils.js'], results: SCENARIOS.typical, time: NOW };

test('stats React equals legacy: main window', { skip: skip || !fs.existsSync(reactEntry), timeout: TIMEOUT }, async () => {
  const { renderStatsIsland } = await import('../../../../testing/page-names/views/stats/StatsView');
  const react = await renderStatsIsland(golden, { ...MAIN, lexical: true });
  const out = await mainScenario(react);
  await react.unmount();
  golden.matchGolden('stats-main', out, { dir: GOLDENS });
});
