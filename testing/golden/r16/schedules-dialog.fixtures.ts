// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scenarios of the schedule dialog, part of schedules.fixtures.ts.

import type { Scenario } from './schedules-page';
import { dialogResults, SHOP, CANCEL, PROJECT, PRESET, SAVE, FOLDER_OFF, TRACK_WEEKDAYS, TRACK_DONE_SCHEDULE, CRON_FILE, NEVER_DUE, FOLDER_DAILY, DELETE, deferred, HARNESSES } from './schedules-page';

export const DIALOG_SCENARIOS: Record<string, () => Scenario> = {
  // --- The dialog ---

  'dialog-new-folder': () => ({
    results: dialogResults(),
    async run(d) {
      await d.open({ cwd: SHOP });
      d.snap('open');
      await d.tick(0);
      d.snap('focused');
      await d.click(CANCEL);
      d.snap('closed');
    },
  }),
  'dialog-new-project-with-tracks': () => ({
    results: dialogResults(),
    async run(d) {
      await d.open({ projectId: 'p1', trackId: 't3', project: PROJECT });
      await d.tick(0);
      d.snap('open');
      await d.input('#sd-name', 'Nightly <build>');
      await d.input('#sd-prompt', 'Run the "nightly" job & report');
      await d.change('#sd-track', 't1');
      d.snap('track-changed');
      await d.click(PRESET('week'));
      await d.change('#sd-weekday', '3');
      await d.input('#sd-time', '07:30');
      d.snap('weekly');
      await d.check('#sd-enabled', false);
      await d.check('#sd-catchup', true);
      await d.click(SAVE);
      d.snap('saved');
    },
  }),
  'dialog-new-project-no-project-node': () => ({
    results: dialogResults(),
    async run(d) {
      await d.open({ projectId: 'p7', trackId: null });
      d.snap('open');
      await d.click(SAVE);
      d.snap('saved');
    },
  }),
  'dialog-presets': () => ({
    results: dialogResults(),
    async run(d) {
      await d.open({ cwd: SHOP });
      d.snap('default-day');
      for (const every of ['15m', '30m', 'hour', 'weekdays', 'week', 'day']) {
        await d.click(PRESET(every));
        d.snap(`preset-${every}`);
      }
      await d.click(PRESET('hour'));
      await d.input('#sd-minute', '42');
      d.snap('minute-42');
      await d.input('#sd-minute', 'abc');
      d.snap('minute-bad');
      await d.click(PRESET('day'));
      await d.input('#sd-time', '23:05');
      d.snap('time-23-05');
      await d.input('#sd-time', '');
      d.snap('time-empty');
      await d.click(PRESET('week'));
      await d.change('#sd-weekday', '0');
      d.snap('sunday');
    },
  }),
  'dialog-edit-folder-schedule': () => ({
    results: dialogResults(),
    async run(d) {
      await d.open({ schedule: FOLDER_OFF });
      await d.tick(0);
      d.snap('open');
      await d.input('#sd-name', 'Weekly review v2');
      await d.click(SAVE);
      d.snap('saved');
    },
  }),
  'dialog-edit-project-schedule': () => ({
    results: dialogResults(),
    async run(d) {
      await d.open({ schedule: TRACK_WEEKDAYS, project: PROJECT });
      d.snap('open');
      await d.change('#sd-track', '');
      d.snap('track-general');
      await d.click(SAVE);
      d.snap('saved');
    },
  }),
  'dialog-edit-on-done-track': () => ({
    results: dialogResults(),
    async run(d) {
      await d.open({ schedule: TRACK_DONE_SCHEDULE, project: PROJECT });
      d.snap('open');
      await d.click(CANCEL);
    },
  }),
  'dialog-edit-cron-file': () => ({
    results: dialogResults(),
    async run(d) {
      await d.open({ schedule: CRON_FILE });
      d.snap('open');
      await d.click(SAVE);
      d.snap('saved-keeps-cron');
      await d.open({ schedule: CRON_FILE });
      await d.click(PRESET('day'));
      d.snap('cron-replaced');
      await d.click(SAVE);
      d.snap('saved-day');
    },
  }),
  'dialog-edit-never-due': () => ({
    results: dialogResults(),
    async run(d) {
      await d.open({ schedule: NEVER_DUE });
      d.snap('open');
      await d.click(CANCEL);
    },
  }),
  'dialog-cli-choice': () => ({
    results: dialogResults(),
    async run(d) {
      await d.open({ cwd: SHOP });
      d.snap('open');
      await d.change('#sd-cli', 'codex');
      d.snap('codex');
      await d.change('#sd-cli', '');
      d.snap('default');
      await d.change('#sd-cli', 'codex');
      await d.click(SAVE);
      d.snap('saved');
    },
  }),
  'dialog-harnesses-fail': () => ({
    results: dialogResults({ getHarnesses: () => Promise.reject(new Error('no registry')) }),
    async run(d) {
      await d.open({ projectId: 'p1', trackId: null, project: PROJECT });
      d.snap('open');
      await d.click(CANCEL);
    },
  }),
  'dialog-harnesses-null': () => ({
    results: dialogResults({ getHarnesses: () => Promise.resolve(null) }),
    async run(d) {
      await d.open({ cwd: SHOP });
      d.snap('open');
      await d.click(CANCEL);
    },
  }),
  'dialog-harnesses-keep-schedule-cli': () => ({
    results: dialogResults(),
    async run(d) {
      await d.open({ schedule: { ...FOLDER_DAILY, cli: 'opencode' } });
      d.snap('open');
      await d.click(CANCEL);
    },
  }),
  'dialog-customize': () => ({
    results: dialogResults(),
    async run(d) {
      await d.open({ cwd: SHOP });
      d.snap('open');
      await d.change('#sd-config-mode', 'custom');
      d.snap('custom');
      d.form().change({ model: 'opus', effort: 'high' });
      await d.click(SAVE);
      d.snap('saved-custom');
    },
  }),
  'dialog-customize-then-defaults': () => ({
    results: dialogResults(),
    async run(d) {
      await d.open({ cwd: SHOP });
      await d.change('#sd-config-mode', 'custom');
      d.form().change({ model: 'opus' });
      await d.change('#sd-config-mode', 'defaults');
      d.snap('back-to-defaults');
      await d.click(SAVE);
      d.snap('saved-defaults');
    },
  }),
  'dialog-customize-existing': () => ({
    results: dialogResults(),
    async run(d) {
      await d.open({ schedule: FOLDER_OFF });
      d.snap('open');
      d.form().change({ model: 'sonnet' });
      await d.click(SAVE);
      d.snap('saved');
    },
  }),
  'dialog-customize-keeps-across-cli': () => ({
    results: dialogResults(),
    async run(d) {
      await d.open({ cwd: SHOP });
      await d.change('#sd-config-mode', 'custom');
      d.form().change({ model: 'opus' });
      await d.change('#sd-cli', 'codex');
      d.snap('codex-defaults');
      await d.change('#sd-config-mode', 'custom');
      d.form().change({ codexModel: 'gpt-demo' });
      await d.change('#sd-cli', '');
      d.snap('claude-again');
      await d.click(SAVE);
      d.snap('saved');
    },
  }),
  'dialog-save-error-then-ok': () => {
    let calls = 0;
    return {
      results: dialogResults({
        createSchedule: () => Promise.resolve(++calls === 1 ? { error: 'Name is required <b>' } : { id: 'new' }),
      }),
      async run(d) {
        await d.open({ cwd: SHOP });
        await d.click(SAVE);
        d.snap('error');
        await d.input('#sd-name', 'Fixed');
        await d.keydown('#sd-name', 'Enter', { metaKey: true });
        d.snap('saved');
      },
    };
  },
  'dialog-update-error': () => ({
    results: dialogResults({ updateSchedule: () => Promise.resolve({ error: 'Gone' }) }),
    async run(d) {
      await d.open({ schedule: FOLDER_DAILY });
      await d.click(SAVE);
      d.snap('error');
      await d.click(CANCEL);
      d.snap('closed');
    },
  }),
  'dialog-context-error': () => ({
    results: dialogResults({ getScheduleContext: () => Promise.resolve({ error: 'No such folder <x>' }) }),
    async run(d) {
      await d.open({ cwd: SHOP });
      d.snap('open');
      await d.click(SAVE);
      d.snap('save-stays-disabled');
      await d.keydown('#sd-name', 'Enter', { ctrlKey: true });
      d.snap('shortcut-does-nothing');
      await d.keydown('#sd-name', 'Escape');
      d.snap('closed');
    },
  }),
  'dialog-defaults-fail': () => ({
    results: dialogResults({ getEffectiveSettings: () => Promise.reject(new Error('settings down')) }),
    async run(d) {
      await d.open({ cwd: SHOP });
      d.snap('open');
    },
  }),
  'dialog-context-without-runtime': () => ({
    results: dialogResults({ getScheduleContext: () => Promise.resolve({ target: { projectPath: SHOP } }) }),
    async run(d) {
      await d.open({ cwd: SHOP });
      d.snap('runtime-defaults-to-claude');
      await d.click(SAVE);
      d.snap('saved');
    },
  }),
  'dialog-delete-confirmed': () => ({
    results: dialogResults(),
    async run(d) {
      await d.open({ schedule: FOLDER_DAILY });
      d.snap('open');
      await d.click(DELETE);
      d.snap('deleted');
    },
  }),
  'dialog-delete-declined': () => ({
    confirm: false,
    results: dialogResults(),
    async run(d) {
      await d.open({ schedule: FOLDER_DAILY });
      await d.click(DELETE);
      d.snap('declined-dialog-already-closed');
    },
  }),
  'dialog-escape-and-shortcuts': () => ({
    results: dialogResults(),
    async run(d) {
      d.listenWindowKeydown();
      await d.open({ cwd: SHOP });
      await d.keydown('#sd-name', 'Enter');
      d.snap('plain-enter-does-nothing');
      await d.keydown('#sd-name', 'a');
      d.snap('other-key');
      await d.keydown('#sd-name', 'Escape');
      d.snap('escaped');
      await d.keydown('body', 'Escape');
      d.snap('escape-without-dialog-reaches-window');
      await d.open({ cwd: SHOP });
      await d.input('#sd-name', 'By ctrl');
      await d.keydown('#sd-prompt', 'Enter', { ctrlKey: true });
      d.snap('ctrl-enter-saved');
      await d.open({ cwd: SHOP });
      await d.keydown('#sd-prompt', 'Enter', { metaKey: true });
      d.snap('meta-enter-saved');
    },
  }),
  'dialog-two-dialogs': () => ({
    results: dialogResults(),
    async run(d) {
      await d.open({ cwd: SHOP });
      await d.open({ schedule: FOLDER_DAILY });
      d.snap('both-open');
      await d.keydown('#sd-name', 'Escape');
      d.snap('after-escape');
    },
  }),
  'dialog-slow-configuration': () => {
    const gate = deferred();
    return {
      results: dialogResults({ getScheduleContext: () => gate.promise }),
      async run(d) {
        await d.open({ cwd: SHOP });
        d.snap('loading');
        gate.resolve({ target: { projectPath: SHOP }, runtime: 'claude' });
        await d.settle();
        d.snap('loaded');
      },
    };
  },
  'dialog-save-waits-for-configuration': () => {
    const gate = deferred();
    return {
      results: dialogResults({ getScheduleContext: () => gate.promise }),
      async run(d) {
        await d.open({ cwd: SHOP });
        await d.keydown('#sd-name', 'Enter', { metaKey: true });
        d.snap('shortcut-while-loading');
        gate.resolve({ target: { projectPath: SHOP }, runtime: 'claude' });
        await d.settle();
        d.snap('saved-once-loaded');
      },
    };
  },
  'dialog-closed-before-configuration': () => {
    const gate = deferred();
    return {
      results: dialogResults({ getScheduleContext: () => gate.promise }),
      async run(d) {
        await d.open({ cwd: SHOP });
        await d.click(CANCEL);
        gate.resolve({ target: { projectPath: SHOP }, runtime: 'claude' });
        await d.settle();
        d.snap('closed-and-quiet');
      },
    };
  },
  'dialog-stale-configuration': () => {
    const first = deferred();
    const second = deferred();
    let calls = 0;
    return {
      results: dialogResults({ getScheduleContext: () => (++calls === 1 ? first.promise : second.promise) }),
      async run(d) {
        await d.open({ cwd: SHOP });
        await d.change('#sd-cli', 'codex');
        d.snap('second-request');
        second.resolve({ target: { projectPath: '/second' }, runtime: 'codex' });
        await d.settle();
        d.snap('second-loaded');
        first.resolve({ target: { projectPath: '/first' }, runtime: 'claude' });
        await d.settle();
        d.snap('first-ignored');
      },
    };
  },
  'dialog-closed-before-harnesses': () => {
    const gate = deferred();
    return {
      results: dialogResults({ getHarnesses: () => gate.promise }),
      async run(d) {
        await d.open({ cwd: SHOP });
        await d.click(CANCEL);
        gate.resolve(HARNESSES);
        await d.settle();
        d.snap('quiet');
      },
    };
  },
};
