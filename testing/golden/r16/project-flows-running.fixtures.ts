// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scenarios of running work, marking projects done and their worktrees, part of project-flows.fixtures.ts.

import type { Scenario } from './project-flows-world';
import { HOME, WEB, PLAIN, SHOP, CONFIRM, CANCEL, DIALOG, patchRecorder } from './project-flows-world';
import { json } from '../read';

export const RUNNING_SCENARIOS: Record<string, Scenario> = {
  // --- worktrees, running work ---
  'worktrees-with-state': {
    results: { getProjectGitStatus: { byPath: { [`${HOME}/web.worktrees/a`]: { git: true, dirty: true }, [`${HOME}/web.worktrees/b`]: { git: false, dirty: true } } } },
    async run(d) {
      d.snap('web', { list: await d.call('projectWorktreesWithState', WEB) });
      d.snap('none', { list: await d.call('projectWorktreesWithState', PLAIN) });
    },
  },
  'worktrees-with-state-git-fails': {
    results: {
      getProjectGitStatus: () => {
        throw new Error('boom');
      },
    },
    async run(d) {
      d.snap('web', { list: await d.call('projectWorktreesWithState', WEB) });
    },
  },
  'delete-project-worktrees': {
    results: {
      detachProjectFolder: (_id: unknown, p: string) => {
        if (p.endsWith('/a')) return { error: 'Failed <a>' };
        return p.endsWith('/b') ? { dirty: true, error: 'dirty' } : { ok: true };
      },
    },
    async run(d) {
      const kept = await d.call('deleteProjectWorktrees', WEB, [
        { path: `${HOME}/web.worktrees/a`, dirty: false },
        { path: `${HOME}/web.worktrees/b`, dirty: true },
        { path: `${HOME}/web.worktrees/c`, dirty: true },
      ]);
      d.snap('done', { kept });
    },
  },
  'running-work-helpers': {
    async run(d) {
      d.world.projectSessions.p1 = [{ sessionId: 's1', name: 'Fix login' }, { sessionId: 's2', summary: 'Terminal <x>' }, { sessionId: 's3' }];
      d.world.running = new Set(['s1', 's2']);
      d.world.tasks = [{ label: 'dev server', projectPath: SHOP.root, run: { running: true } }, { label: 'idle task', projectPath: SHOP.root, run: { running: false } }, { label: 'no run' }];
      d.world.sessionBusyState = new Map([
        ['s1', true],
        ['s2', false],
      ]);
      // Mid-turn state is read from the world's map: both sides see it.
      const running = json(await d.call('runningWorkInProject', SHOP));
      d.snap('running', { running, any: await d.call('anyRunningWork', running), lines: await d.call('runningWorkLines', running), busy: await d.call('busyNote', running) });
      const idle = { sessions: [], tasks: [], busy: [] };
      d.snap('idle', { any: await d.call('anyRunningWork', idle), lines: await d.call('runningWorkLines', idle), busy: await d.call('busyNote', idle) });
      const two = { sessions: running.sessions, tasks: [], busy: running.sessions };
      d.snap('two-busy', { busy: await d.call('busyNote', two), lines: await d.call('runningWorkLines', two) });
      const noBusyField = { sessions: running.sessions, tasks: [] };
      d.snap('no-busy-field', { busy: await d.call('busyNote', noBusyField), lines: await d.call('runningWorkLines', noBusyField) });
      d.world.running = new Set();
      d.snap('none-running', { running: await d.call('runningWorkInProject', SHOP) });
    },
  },
  'stop-running-work': {
    results: {
      stopSession: (id: string) => (id === 's2' ? Promise.reject(new Error('gone')) : Promise.resolve(true)),
      stopTask: () => {
        throw new Error('no task');
      },
    },
    async run(d) {
      const running = {
        sessions: [{ sessionId: 's1' }, { sessionId: 's2' }],
        tasks: [
          { label: 'dev', projectPath: '/p' },
          { label: 'lint', projectPath: '/p' },
        ],
        busy: [],
      };
      await d.call('stopRunningWork', running);
      d.snap('stopped', { pty: [...d.world.activePtyIds] });
    },
  },
  'dialog-list-html': {
    async run(d) {
      const many = Array.from({ length: 11 }, (_, i) => `item <${i + 1}>`);
      d.snap('lists', { three: await d.call('dialogListHtml', ['a', 'b & c', '<d>']), many: await d.call('dialogListHtml', many), capped: await d.call('dialogListHtml', many, 3), empty: await d.call('dialogListHtml', []) });
    },
  },
  // --- stop all ---
  'confirm-stop-work': {
    async run(d) {
      d.world.sessionBusyState = new Map([['s1', true]]);
      const work = {
        sessions: [
          { sessionId: 's1', name: 'Fix login' },
          { sessionId: 's2', name: 'Docs' },
        ],
        tasks: [{ label: 'dev server' }],
        busy: [{ sessionId: 's1' }],
      };
      const run = await d.start('confirmStopWork', SHOP, work);
      await d.settle();
      d.snap('open');
      await d.click(CONFIRM);
      d.snap('confirmed', { answer: await run.done });
    },
  },
  'confirm-stop-work-where-many': {
    async run(d) {
      const sessions = Array.from({ length: 10 }, (_, i) => ({ sessionId: `x${i}`, name: `Session ${i}` }));
      const run = await d.start('confirmStopWork', SHOP, { sessions, tasks: [], busy: [] }, { where: 'matching "api"' });
      await d.settle();
      d.snap('open');
      await d.click(CANCEL);
      d.snap('cancelled', { answer: await run.done });
    },
  },
  'confirm-stop-work-escape': {
    async run(d) {
      const run = await d.start('confirmStopWork', null, { sessions: [{ sessionId: 's1', name: 'One' }], tasks: [{ label: 't' }], busy: [] });
      await d.settle();
      d.snap('open');
      await d.keydown(DIALOG, 'Escape');
      d.snap('escaped', { answer: await run.done });
    },
  },
  'stop-all-in-project': {
    async run(d) {
      d.world.projectSessions.p1 = [{ sessionId: 's1', name: 'One' }];
      await d.call('stopAllInProject', SHOP);
      d.snap('nothing-running');
      d.world.running = new Set(['s1']);
      let run = await d.start('stopAllInProject', SHOP);
      await d.settle();
      d.snap('open');
      await d.click(CANCEL);
      await run.done;
      d.snap('cancelled');
      run = await d.start('stopAllInProject', SHOP);
      await d.settle();
      await d.click(CONFIRM);
      await run.done;
      d.snap('stopped', { pty: [...d.world.activePtyIds] });
    },
  },
  // --- mark done ---
  'mark-done-running': {
    async run(d) {
      d.world.sessionBusyState = new Map([
        ['s1', true],
        ['s2', true],
      ]);
      const running = {
        sessions: [
          { sessionId: 's1', name: 'One' },
          { sessionId: 's2', name: 'Two' },
        ],
        tasks: [{ label: 'dev' }],
        busy: [{ sessionId: 's1' }, { sessionId: 's2' }],
      };
      const run = await d.start('confirmMarkDone', PLAIN, { running, schedules: [], worktrees: [] });
      await d.settle();
      d.snap('open');
      await d.click(CONFIRM);
      d.snap('confirmed', { answer: await run.done });
    },
  },
  'mark-done-schedules': {
    async run(d) {
      const none = { sessions: [], tasks: [], busy: [] };
      const run = await d.start('confirmMarkDone', PLAIN, { running: none, schedules: [{ name: 'Nightly <build>' }, { name: 'Weekly' }], worktrees: [] });
      await d.settle();
      d.snap('open');
      await d.click(CANCEL);
      d.snap('cancelled', { answer: await run.done });
    },
  },
  'mark-done-one-worktree': {
    async run(d) {
      const none = { sessions: [], tasks: [], busy: [] };
      const worktrees = [{ path: `${HOME}/web.worktrees/a`, branch: 'a', dirty: true }];
      const run = await d.start('confirmMarkDone', WEB, { running: none, schedules: [], worktrees });
      await d.settle();
      d.snap('open');
      await d.check('input[value="delete"]', true);
      d.snap('delete-selected');
      await d.check('input[value="keep"]', true);
      d.snap('keep-selected');
      await d.check('input[value="delete"]', true);
      await d.click(CONFIRM);
      d.snap('confirmed', { answer: await run.done });
    },
  },
  'mark-done-many-worktrees': {
    async run(d) {
      const none = { sessions: [], tasks: [], busy: [] };
      const worktrees = [
        { path: `${HOME}/web.worktrees/a`, branch: 'a', dirty: true },
        { path: `${HOME}/web.worktrees/b`, branch: '', dirty: false },
        { path: `/other/<c>`, branch: 'c', dirty: true },
      ];
      const run = await d.start('confirmMarkDone', WEB, { running: none, schedules: [{ name: 'Nightly' }], worktrees });
      await d.settle();
      d.snap('open');
      await d.check('input[value="delete"]', true);
      d.snap('delete-selected');
      await d.click(CONFIRM);
      d.snap('confirmed', { answer: await run.done });
    },
  },
  'mark-done-clean-worktrees-keep-escape': {
    async run(d) {
      const none = { sessions: [], tasks: [], busy: [] };
      const worktrees = [
        { path: `${HOME}/web.worktrees/a`, branch: 'a', dirty: false },
        { path: `${HOME}/web.worktrees/b`, branch: 'b', dirty: false },
      ];
      let run = await d.start('confirmMarkDone', WEB, { running: none, schedules: [], worktrees });
      await d.settle();
      d.snap('open');
      await d.click(CONFIRM);
      d.snap('kept', { answer: await run.done });
      run = await d.start('confirmMarkDone', WEB, { running: none, schedules: [], worktrees });
      await d.settle();
      await d.keydown(DIALOG, 'Escape');
      d.snap('escaped', { answer: await run.done });
    },
  },
  'toggle-track-done': {
    async run(d) {
      const track = { id: 't1', name: 'Build', status: 'active' };
      const patch = patchRecorder(d);
      await d.call('toggleTrackDone', SHOP, track, patch);
      d.snap('no-schedules');
      d.world.schedules = [
        { trackId: 't1', enabled: true },
        { trackId: 't1', enabled: false },
        { trackId: 't2', enabled: true },
      ];
      await d.call('toggleTrackDone', SHOP, track, patch);
      d.snap('one-paused');
      d.world.schedules = [
        { trackId: 't1', enabled: true },
        { trackId: 't1', enabled: true },
      ];
      await d.call('toggleTrackDone', SHOP, track, patch);
      d.snap('two-paused');
      await d.call('toggleTrackDone', SHOP, { ...track, status: 'done' }, patch);
      d.snap('reopen');
    },
  },
  'toggle-track-done-declined': {
    confirm: false,
    async run(d) {
      d.world.schedules = [{ trackId: 't1', enabled: true }];
      await d.call('toggleTrackDone', SHOP, { id: 't1', name: 'Build', status: 'active' }, patchRecorder(d));
      d.snap('done');
    },
  },
  'toggle-project-reopen': {
    async run(d) {
      await d.call('toggleProjectDone', { ...SHOP, status: 'done' });
      d.snap('done');
    },
  },
  'toggle-project-reopen-error': {
    results: { updateProject: { error: 'Could not save.' } },
    async run(d) {
      await d.call('toggleProjectDone', { ...SHOP, status: 'done' });
      d.snap('done');
    },
  },
  'toggle-project-nothing-to-ask': {
    async run(d) {
      await d.call('toggleProjectDone', PLAIN);
      d.snap('done');
    },
  },
  'toggle-project-confirm-keep': {
    results: { getProjectGitStatus: { byPath: { [`${HOME}/web.worktrees/b`]: { git: true, dirty: true } } } },
    async run(d) {
      d.world.projectSessions.p2 = [{ sessionId: 's1', name: 'One' }];
      d.world.running = new Set(['s1']);
      d.world.schedules = [
        { name: 'Nightly', enabled: true },
        { name: 'Off', enabled: false },
      ];
      const run = await d.start('toggleProjectDone', WEB);
      await d.settle();
      d.snap('open');
      await d.click(CONFIRM);
      await run.done;
      d.snap('done', { pty: [...d.world.activePtyIds] });
    },
  },
  'toggle-project-confirm-delete': {
    results: {
      getProjectGitStatus: { byPath: { [`${HOME}/web.worktrees/b`]: { git: true, dirty: true } } },
      detachProjectFolder: (_id: unknown, p: string) => (p.endsWith('/b') ? { error: 'Locked', dirty: true } : { ok: true }),
    },
    async run(d) {
      const run = await d.start('toggleProjectDone', WEB);
      await d.settle();
      await d.check('input[value="delete"]', true);
      d.snap('delete-selected');
      await d.click(CONFIRM);
      await run.done;
      d.snap('done');
    },
  },
  'toggle-project-cancel': {
    async run(d) {
      d.world.projectSessions.p2 = [{ sessionId: 's1', name: 'One' }];
      d.world.running = new Set(['s1']);
      const run = await d.start('toggleProjectDone', WEB);
      await d.settle();
      await d.click(CANCEL);
      await run.done;
      d.snap('done', { pty: [...d.world.activePtyIds] });
    },
  },
  'toggle-project-update-error': {
    results: { updateProject: { error: 'Could not save.' } },
    async run(d) {
      await d.call('toggleProjectDone', PLAIN);
      d.snap('done');
    },
  },
};
