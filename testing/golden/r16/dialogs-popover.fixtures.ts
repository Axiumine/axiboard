// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scenarios of the new session popover, the launches and the runtime labels, part of dialogs.fixtures.ts.

import type { Scenario } from './dialogs-world';
import { PROJECT, harnesses, HARNESSES, settings, EFFECTIVE, TRACK_PROJECT, BODY } from './dialogs-world';

let releaseHarnesses: (value: unknown) => void = () => {};

export const POPOVER_SCENARIOS: Record<string, Scenario> = {
  // ---- New session popover ----
  'popover-claude-until-answered': {
    results: { getHarnesses: () => new Promise(() => {}) },
    async run(d) {
      await d.call({ op: 'popover', project: PROJECT });
      d.snap('open-claude-only');
    },
  },
  'popover-harness-list': {
    results: { ...harnesses(HARNESSES), ...settings(EFFECTIVE) },
    async run(d) {
      await d.call({ op: 'popover', project: TRACK_PROJECT });
      d.snap('open');
      await d.click('.popover-option-codex');
      d.snap('launched-codex');
    },
  },
  'popover-configure': {
    results: { ...harnesses(HARNESSES), ...settings(EFFECTIVE) },
    async run(d) {
      await d.call({ op: 'popover', project: PROJECT });
      await d.click('.popover-option-codex:nth-of-type(4)');
      d.snap('configure-opens-dialog');
    },
  },
  'popover-terminal': {
    results: { ...harnesses(HARNESSES), openTerminal: () => Promise.resolve({ ok: true }) },
    async run(d) {
      await d.call({ op: 'popover', project: TRACK_PROJECT });
      await d.click('.popover-option-terminal');
      d.snap('terminal-launched');
    },
  },
  'popover-harness-failures': {
    results: { getHarnesses: () => Promise.reject(new Error('offline')) },
    async run(d) {
      await d.call({ op: 'popover', project: PROJECT });
      d.snap('rejected-keeps-claude');
      d.setResult('getHarnesses', () => Promise.resolve([]));
      await d.call({ op: 'popover', project: PROJECT });
      d.snap('empty-list');
      d.setResult('getHarnesses', () => Promise.resolve([{ id: 'codex', label: 'Codex', enabled: false }]));
      await d.call({ op: 'popover', project: PROJECT });
      d.snap('none-enabled');
      d.setResult('getHarnesses', () => Promise.resolve(null));
      await d.call({ op: 'popover', project: PROJECT });
      d.snap('null-list');
    },
  },
  'popover-replaces-existing': {
    results: harnesses(HARNESSES),
    async run(d) {
      await d.call({ op: 'popover', project: PROJECT });
      await d.call({ op: 'popover', project: TRACK_PROJECT });
      d.snap('one-popover');
    },
  },
  'popover-click-outside': {
    results: harnesses(HARNESSES),
    async run(d) {
      await d.call({ op: 'popover', project: PROJECT });
      await d.dispatch(BODY, 'mousedown');
      d.snap('mousedown-before-listener-keeps-open');
      await d.tick(0);
      await d.dispatch('.new-session-popover', 'mousedown');
      await d.dispatch('#anchor', 'mousedown');
      d.snap('inside-and-anchor-keep-open');
      await d.dispatch(BODY, 'mousedown');
      d.snap('outside-closes');
      await d.dispatch(BODY, 'mousedown');
      d.snap('listener-gone');
    },
  },
  'popover-closed-before-answer': {
    results: {
      getHarnesses: () =>
        new Promise((resolve) => {
          releaseHarnesses = resolve;
        }),
    },
    async run(d) {
      await d.call({ op: 'popover', project: PROJECT });
      d.snap('open-claude-only');
      await d.tick(0);
      await d.dispatch(BODY, 'mousedown');
      releaseHarnesses(HARNESSES);
      await d.settle();
      d.snap('closed-stays-closed');
    },
  },
  'popover-position-below': {
    results: harnesses(HARNESSES),
    async run(d) {
      await d.call({ op: 'popover', project: PROJECT, anchor: { top: 100, bottom: 130, left: 50 }, viewport: { width: 800, height: 600 } });
      d.snap('below-anchor');
    },
  },
  'popover-position-above-and-clamped': {
    results: harnesses(HARNESSES),
    async run(d) {
      await d.call({ op: 'popover', project: PROJECT, anchor: { top: 500, bottom: 530, left: 780 }, viewport: { width: 800, height: 600 } });
      d.snap('above-anchor-left-clamped');
      await d.dispatch(BODY, 'mousedown');
      await d.call({ op: 'popover', project: PROJECT, anchor: { top: 10, bottom: 40, left: -30 }, viewport: { width: 800, height: 600 } });
      d.snap('left-not-negative');
    },
  },

  // ---- Launch helpers ----
  'launch-terminal-new-project': {
    results: { openTerminal: () => Promise.resolve({ ok: true }) },
    async run(d) {
      await d.call({ op: 'launchTerminal', project: PROJECT });
      d.snap('launched');
    },
  },
  'launch-terminal-known-project-with-track': {
    results: { openTerminal: () => Promise.resolve({ ok: true }) },
    async run(d) {
      const known = { folder: '-work-demo-shop', projectPath: '/work/demo/shop', sessions: [{ sessionId: 'old' }] };
      d.world.cachedProjects.push(known);
      d.world.cachedAllProjects.push({ ...known, sessions: [{ sessionId: 'old' }] });
      await d.call({ op: 'launchTerminal', project: TRACK_PROJECT, show: false });
      d.snap('launched-hidden');
      await d.call({ op: 'launchTerminal', project: { projectPath: '/work/demo/shop', projectId: 'p2' } });
      d.snap('launched-second');
    },
  },
  'launch-terminal-fails': {
    results: { openTerminal: () => Promise.resolve({ ok: false, error: 'no shell' }) },
    async run(d) {
      await d.call({ op: 'launchTerminal', project: PROJECT });
      d.snap('failed');
    },
  },
  'launch-terminal-without-optional-hooks': {
    results: { openTerminal: () => Promise.resolve({ ok: true }) },
    async run(d) {
      d.removeGlobal('injectPendingIntoTree');
      d.removeGlobal('endTerminalReplay');
      await d.call({ op: 'launchTerminal', project: PROJECT });
      d.snap('launched');
    },
  },
  'open-raw-existing-entry': {
    results: { openTerminal: () => Promise.resolve({ ok: true }) },
    async run(d) {
      d.world.openSessions.set('T1', d.world.makeEntry('T1'));
      await d.call({ op: 'openRaw', session: { sessionId: 'T1', projectPath: '/work/demo/shop', projectId: 'p1', trackId: 't1', type: 'terminal' } });
      d.snap('reattached');
      await d.call({ op: 'openRaw', session: { sessionId: 'T2', projectPath: '/work/demo/shop', type: 'terminal' }, show: false });
      d.snap('new-entry-not-shown');
      await d.call({ op: 'openRaw', session: { sessionId: 'T3', projectPath: '/work/demo/shop', type: 'terminal' }, noOptions: true });
      d.snap('default-options-show');
    },
  },
  'open-raw-error': {
    results: { openTerminal: () => Promise.resolve({ ok: false, error: 'pty gone' }) },
    async run(d) {
      await d.call({ op: 'openRaw', session: { sessionId: 'T1', projectPath: '/work/demo/shop', type: 'terminal' } });
      d.snap('failed');
    },
  },
  'fork-session': {
    results: settings(EFFECTIVE),
    async run(d) {
      await d.call({ op: 'fork', session: { sessionId: 'S1', projectPath: '/work/demo/shop', runtime: 'codex' }, project: TRACK_PROJECT });
      await d.call({ op: 'fork', session: { sessionId: 'S2', projectPath: '/work/demo/shop' }, project: PROJECT });
      d.snap('forked');
    },
  },
  'resolve-defaults': {
    results: settings({ permissionMode: null, chrome: false, addDirs: '', codexModel: 'm', opencodeEffort: 'high', unrelated: 1, hiddenProjects: [] }),
    async run(d) {
      await d.call({ op: 'resolveDefaults', project: PROJECT });
      d.setResult('getEffectiveSettings', () => Promise.resolve(null));
      await d.call({ op: 'resolveDefaults', project: PROJECT });
      d.setResult('getEffectiveSettings', () => Promise.resolve({}));
      await d.call({ op: 'resolveDefaults', project: PROJECT });
      d.snap('done');
    },
  },
  'runtime-labels': {
    async run(d) {
      for (const runtime of ['claude', 'codex', 'opencode', 'future-cli', undefined, null, '']) {
        // No runtime is no key at all: the drivers pass `op.runtime`, undefined either way.
        await d.call({ op: 'runtimeLabel', ...(runtime === undefined ? {} : { runtime }) });
      }
      d.snap('done');
    },
  },
};
