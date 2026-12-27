// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Stats view's refresh (src/renderer/views/stats/StatsView.tsx, the React
// rewrite of stats-view.js): what a failed or a successful refresh leaves on
// screen. Rendered in jsdom through the golden harness (testing/golden).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const golden = require('../testing/golden');

const missing = golden.missingDeps();
const skip = missing || false;

async function render({ stats = null, statsError = null, usage = {}, codexUsage = {}, reject = false, rejectCache = false } = {}) {
  const React = require('react');
  const { StatsBody, resetStatsCache } = require('../src/renderer/views/stats/StatsView.tsx');
  resetStatsCache();
  let load = null;
  const view = await golden.renderReact(
    React.createElement(StatsBody, {
      onReady: (fn) => {
        load = fn;
      },
    }),
    {
      results: {
        refreshStats: () => (reject ? Promise.reject(new Error('IPC unavailable')) : Promise.resolve({ stats, statsError, usage })),
        getStats: () => (rejectCache ? Promise.reject(new Error('cache unavailable')) : Promise.resolve(stats)),
        getCodexUsage: () => Promise.resolve(codexUsage),
      },
    },
  );
  await view.run(() => load());
  const body = view.container;
  const rendered = {
    charts: [...body.querySelectorAll('.daily-chart-container')],
    usage: [...body.querySelectorAll('.usage-container')].map((panel) => ({ runtime: panel.className.match(/usage-container-(\w+)/)[1] })),
  };
  const error = body.querySelector('.stats-refresh-error') || undefined;
  const result = { body: { innerHTML: body.innerHTML, spinner: !!body.querySelector('.stats-spinner') }, rendered, error };
  await view.unmount();
  return result;
}

test('failed refresh keeps cached charts and both independent usage panels visible', { skip }, async () => {
  const stats = { lastComputedDate: '2026-08-20', dailyActivity: [] };
  const { rendered, error } = await render({
    stats,
    statsError: 'Stats cache did not advance after refreshing.',
    usage: { session: 12 },
    codexUsage: { limits: [{ percent: 20 }] },
  });
  assert.equal(rendered.charts.length, 1);
  assert.deepEqual(
    rendered.usage.map((panel) => panel.runtime),
    ['claude', 'codex'],
  );
  assert.match(error.textContent, /Stats refresh failed.*did not advance.*Showing cached data/);
  assert.equal(error.getAttribute('role'), 'status');
});

test('first-time refresh failure displays its error instead of the no-sessions empty state', { skip }, async () => {
  const { body, error } = await render({ statsError: 'Claude exited before stats finished.' });
  assert.match(error.textContent, /Claude exited/);
  assert.doesNotMatch(error.textContent, /Showing cached/);
  assert.doesNotMatch(body.innerHTML, /Run some sessions first/);
});

test('successful repeat refresh displays no error', { skip }, async () => {
  const { error, rendered } = await render({ stats: { lastComputedDate: '2026-09-06' } });
  assert.equal(error, undefined);
  assert.equal(rendered.charts.length, 1);
});

test('IPC rejection displays a failure while falling back to cached charts', { skip }, async () => {
  const { error, rendered } = await render({ stats: { lastComputedDate: '2026-08-20' }, reject: true });
  assert.match(error.textContent, /Could not refresh stats.*Showing cached data/);
  assert.equal(rendered.charts.length, 1);
});

test('a failed cache fallback still clears the spinner and displays the error', { skip }, async () => {
  const { body, error } = await render({ reject: true, rejectCache: true });
  assert.match(error.textContent, /Could not refresh stats/);
  assert.equal(body.spinner, false);
});
