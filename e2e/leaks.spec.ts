// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Memory leaks of the real app's screens. Each scenario opens and closes a screen many times; after a forced garbage
// collection the window must hold no more DOM nodes, event listeners and JavaScript heap than after the first rounds,
// beyond a small allowance. A screen that leaks keeps what it drew each time, and grows past it in a few rounds.
//
// The counts come from the Chrome DevTools Protocol (Memory.getDOMCounters, Runtime.getHeapUsage). When one grows, the
// test saves three heap snapshots in its output folder (before one more round, after it, after another) and memlab
// tells what holds the objects the first of these rounds made and the second did not free:
//   npx memlab find-leaks --baseline baseline.heapsnapshot --target target.heapsnapshot --final final.heapsnapshot
import * as fs from 'node:fs';
import type { CDPSession, Page, TestInfo } from '@playwright/test';
import { expect, test } from './fixtures';

/** Rounds before the first measure (lazy modules, caches and first paints settle), then rounds measured. */
const WARM_UP = 3;
const ROUNDS = 12;

/** What may stay after the measured rounds: far below what one round of a leaking screen keeps. */
const ALLOWANCE = { nodes: 150, listeners: 20, heapBytes: 3 * 1024 * 1024 };

interface Counts {
  readonly nodes: number;
  readonly listeners: number;
  readonly heapBytes: number;
}

async function counts(cdp: CDPSession): Promise<Counts> {
  // Twice: the first collection can free objects whose finalizers release more.
  await cdp.send('HeapProfiler.collectGarbage');
  await cdp.send('HeapProfiler.collectGarbage');
  const dom = await cdp.send('Memory.getDOMCounters');
  const heap = await cdp.send('Runtime.getHeapUsage');
  return { nodes: dom.nodes, listeners: dom.jsEventListeners, heapBytes: heap.usedSize };
}

async function saveSnapshot(cdp: CDPSession, file: string): Promise<void> {
  const chunks: string[] = [];
  const onChunk = ({ chunk }: { chunk: string }): void => {
    chunks.push(chunk);
  };
  cdp.on('HeapProfiler.addHeapSnapshotChunk', onChunk);
  await cdp.send('HeapProfiler.collectGarbage');
  await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false });
  cdp.off('HeapProfiler.addHeapSnapshotChunk', onChunk);
  fs.writeFileSync(file, chunks.join(''));
}

interface Scenario {
  readonly name: string;
  open(page: Page): Promise<void>;
  close(page: Page): Promise<void>;
}

/** Runs a scenario's rounds and fails when the window keeps more than the allowance. */
async function expectNoLeak(page: Page, scenario: Scenario, testInfo: TestInfo): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  const round = async (): Promise<void> => {
    await scenario.open(page);
    await scenario.close(page);
  };
  for (let i = 0; i < WARM_UP; i++) await round();
  const before = await counts(cdp);
  for (let i = 0; i < ROUNDS; i++) await round();
  const after = await counts(cdp);
  const grown = {
    nodes: after.nodes - before.nodes,
    listeners: after.listeners - before.listeners,
    heapBytes: after.heapBytes - before.heapBytes,
  };
  const leaks = grown.nodes > ALLOWANCE.nodes || grown.listeners > ALLOWANCE.listeners || grown.heapBytes > ALLOWANCE.heapBytes;
  if (leaks) {
    await saveSnapshot(cdp, testInfo.outputPath('baseline.heapsnapshot'));
    await round();
    await saveSnapshot(cdp, testInfo.outputPath('target.heapsnapshot'));
    await round();
    await saveSnapshot(cdp, testInfo.outputPath('final.heapsnapshot'));
  }
  await testInfo.attach('counts', { body: JSON.stringify({ before, after, grown, rounds: ROUNDS }, null, 2), contentType: 'application/json' });
  expect(grown.nodes, `DOM nodes kept after ${String(ROUNDS)} rounds of ${scenario.name}`).toBeLessThanOrEqual(ALLOWANCE.nodes);
  expect(grown.listeners, `event listeners kept after ${String(ROUNDS)} rounds of ${scenario.name}`).toBeLessThanOrEqual(ALLOWANCE.listeners);
  expect(grown.heapBytes, `heap bytes kept after ${String(ROUNDS)} rounds of ${scenario.name}`).toBeLessThanOrEqual(ALLOWANCE.heapBytes);
}

const SCENARIOS: readonly Scenario[] = [
  {
    name: 'the task manager',
    open: async (page) => {
      await page.locator('#task-manager-tab').click();
      await expect(page.locator('#process-viewer')).toBeVisible();
    },
    close: async (page) => {
      await page.locator('#process-viewer-close').click();
      await expect(page.locator('#process-viewer')).toBeHidden();
    },
  },
  {
    name: 'the global settings',
    open: async (page) => {
      await page.locator('#global-settings-btn').click();
      await expect(page.locator('#settings-viewer')).toBeVisible();
      await page.locator('#sv-tab-editor').click();
      await expect(page.locator('#sv-pane-editor')).toBeVisible();
    },
    close: async (page) => {
      await page.locator('#sv-close-btn').click();
      await expect(page.locator('#settings-viewer')).toBeHidden();
    },
  },
  {
    name: 'the sidebar tabs',
    open: async (page) => {
      for (const [tab, selector] of Object.entries({ projects: '#projects-content', agents: '#agents-content', plans: '#plans-content', memory: '#memory-content' })) {
        await page.locator(`.sidebar-tab[data-tab="${tab}"]`).click();
        await expect(page.locator(selector)).toBeVisible();
      }
    },
    close: async (page) => {
      await page.locator('.sidebar-tab[data-tab="sessions"]').click();
      await expect(page.locator('#overview-panel')).toBeVisible();
    },
  },
];

for (const scenario of SCENARIOS) {
  test(`opening and closing ${scenario.name} keeps no memory`, async ({ axiboard }, testInfo) => {
    await expectNoLeak(axiboard.page, scenario, testInfo);
  });
}
