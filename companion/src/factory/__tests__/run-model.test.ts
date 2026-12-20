// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { defaultFactorySettings } from '@axiboard/shared/factory-settings';
import type { FactoryStateDto } from '@axiboard/shared/remote/dto-factory';
import { NO_JOBS_REDUCED, OPEN_APP_NOTE_SHOWN_ON, REDUCED_NOTE, REDUCED_MISSING, closesJob, emptyJobsText, factoryViews, fullStateOf, isFullState, jobBesideList, openAppNote, pauseLine, reducedText, runView, shownView, type FactoryView } from '../run-model';

const state = (over: Partial<FactoryStateDto> = {}): FactoryStateDto => ({
  projectId: 'p1', rev: '1', enabled: true, level: 'pr', paused: false, autopilot: false, running: 0, concurrency: 3, startedToday: 0, dailyJobs: 5, quota: null, jobs: [],
  settings: { ...defaultFactorySettings(), enabled: true }, marks: [], folders: [], ...over,
});

describe('the full tab or the reduced one', () => {
  it('is the full one only when the computer offers the work items and the state holds the settings', () => {
    const full = state();
    expect(fullStateOf(true, full)).toBe(full);
    expect(fullStateOf(false, full)).toBeNull();
    expect(fullStateOf(true, state({ settings: undefined }))).toBeNull();
    expect(fullStateOf(true, undefined)).toBeNull();
  });

  it('puts Jobs and Settings in the bar, and the Timeline between them when the tab has one and the settings offer the Gantt view', () => {
    const settings = defaultFactorySettings();
    expect(factoryViews(settings, false).map((view) => view.label)).toEqual(['Jobs', 'Settings']);
    expect(factoryViews(settings, true).map((view) => view.key)).toEqual(['jobs', 'timeline', 'settings']);
    expect(factoryViews({ ...settings, gantt: false }, true).map((view) => view.key)).toEqual(['jobs', 'settings']);
  });

  it('shows the view the user chose, Jobs when it is gone, and Jobs over the settings when a job was opened from another screen', () => {
    const views = factoryViews({ ...defaultFactorySettings(), gantt: false }, true);
    expect(shownView(views, 'settings', null)).toBe('settings');
    expect(shownView(views, 'timeline', null)).toBe('jobs');
    expect(shownView(views, 'settings', 'job-1')).toBe('jobs');
    expect(shownView(factoryViews(defaultFactorySettings(), true), 'timeline', 'job-1')).toBe('timeline');
  });

  it('tells a state with settings from one without', () => {
    expect(isFullState(state())).toBe(true);
    expect(isFullState(state({ settings: undefined }))).toBe(false);
  });

  it('says what the reduced tab is for: a computer with no tab at all, or with the old one', () => {
    expect(reducedText(false)).toBe(REDUCED_MISSING);
    expect(reducedText(true)).toBe(REDUCED_NOTE);
    expect(REDUCED_MISSING).toBe('The computer does not offer the Factory tab. Update Axiboard on it.');
    expect(REDUCED_NOTE).toBe('The computer does not offer the full Factory tab. Update Axiboard on it.');
  });
});

describe('runView', () => {
  const full = (over: Partial<FactoryStateDto> = {}) => runView(state(over) as Parameters<typeof runView>[0]);

  it('says Idle when nothing runs and nothing holds the factory back', () => {
    expect(full().headline).toBe('Idle');
    expect(full().chips).toEqual([]);
  });

  it('says how many jobs run of how many may', () => {
    expect(full({ running: 1 }).headline).toBe('Running 1 of 3');
    expect(full({ running: 1 }).slots).toBe('Slots 1/3');
  });

  it('says why a pause holds the factory, with the words of the engine beside it', () => {
    const paused = full({ paused: true, settings: { ...defaultFactorySettings(), enabled: true, pausedWhy: 'Paused by Stop all.' } });
    expect(paused.headline).toBe('Paused');
    expect(paused.chips).toEqual([{ key: 'paused', label: 'Paused', title: 'Paused by Stop all.', why: 'Paused by Stop all.' }]);
    expect(paused.notes).toEqual(['Paused by Stop all.']);
  });

  it('names every other reason after the first, each with what the engine says of it', () => {
    const quota = { sessionPercent: 91, weekPercent: 12, resetsAt: null, pausedBy: 'quota' as const };
    const view = full({ paused: true, quota, waitingFor: 'resources' });
    expect(view.headline).toBe('Paused');
    expect(view.notes).toEqual(['Paused: quota', 'Waiting for CPU or memory', 'The machine is busy: a new stage starts when it has room.']);
  });

  it('says a pause by the quota, and the machine that has no room', () => {
    const quota = { sessionPercent: 91, weekPercent: 12, resetsAt: null, pausedBy: 'quota' as const };
    expect(full({ quota }).headline).toBe('Paused: quota');
    const busy = full({ waitingFor: 'resources', resources: { load: 3.2, cpus: 4, freeMb: 300 } });
    expect(busy.headline).toBe('Waiting for CPU or memory');
    expect(busy.chips[0]?.title).toMatch(/Load 3.2 on 4 CPUs/);
  });

  it('says the quota, the day, and the providers that take no new stage', () => {
    const view = full({
      quota: { sessionPercent: 42, weekPercent: 10, resetsAt: null, pausedBy: null }, startedToday: 2,
      providerPause: { codex: { reason: 'login' }, opencode: { reason: 'quota used up', until: '2026-12-20T18:00:00.000Z' } },
    });
    expect(view.quota).toBe('Quota 5h 42% · week 10%');
    expect(view.today).toBe('Today 2/5 jobs');
    expect(view.providerPauses).toEqual([
      { key: 'codex', text: 'Codex paused: login' },
      { key: 'opencode', text: 'OpenCode paused: quota used up', until: '2026-12-20T18:00:00.000Z' },
    ]);
  });

  it('names the level of autonomy with its description, and what keeps L3 closed', () => {
    const view = full({ mergedCount: 4 });
    expect(view.autonomy).toBe('assisted');
    expect(view.autonomyLabel).toBe('L1 Assisted');
    expect(view.autonomyNote).toMatch(/goes on by itself to the pull request/);
    expect(view.mergeLock).toBe('After 10 merged jobs (now 4).');
  });

  it('keeps no lock once ten jobs were merged', () => {
    expect(full({ mergedCount: 10 }).mergeLock).toBeNull();
  });

  it('shows the pause button as Resume while paused, and Stop all only while a job runs', () => {
    expect(full().pauseLabel).toBe('Pause');
    expect(full({ paused: true }).pauseLabel).toBe('Resume');
    expect(full().canStop).toBe(false);
    expect(full({ running: 2 }).canStop).toBe(true);
  });
});

describe('the line of a provider pause', () => {
  it('says until when the pause lasts, as the desktop does when the pointer rests on its chip, and nothing more when the engine does not know', () => {
    expect(pauseLine({ key: 'codex', text: 'Codex paused: login' })).toBe('Codex paused: login');
    const until = '2026-12-20T18:00:00.000Z';
    expect(pauseLine({ key: 'opencode', text: 'OpenCode paused: quota used up', until })).toBe(`OpenCode paused: quota used up (until ${new Date(until).toLocaleString()})`);
  });
});

describe('where a job opens', () => {
  it('beside the list from a full tablet up, and in place of the tab on a phone or a small tablet', () => {
    expect([360, 599, 600, 743].map(jobBesideList)).toEqual([false, false, false, false]);
    expect([744, 1024, 1600].map(jobBesideList)).toEqual([true, true, true]);
  });
});

describe('the bar of views while a job is open', () => {
  it('leaves the job on a narrow screen, where it takes the tab, so a button of the bar always shows its view', () => {
    expect(['jobs', 'timeline', 'settings'].map((view) => closesJob(view as FactoryView, false))).toEqual([true, true, true]);
  });

  it('keeps the job beside the list or the Timeline on a wide one, and leaves it for the settings', () => {
    expect(['jobs', 'timeline', 'settings'].map((view) => closesJob(view as FactoryView, true))).toEqual([false, false, true]);
  });
});

describe('what the jobs say when there are none', () => {
  it('points to Run the queue only where the tab has that button', () => {
    expect(emptyJobsText(true)).toBe('No jobs yet. Choose work with Run the queue.');
    expect(emptyJobsText(false)).toBe(NO_JOBS_REDUCED);
    expect(NO_JOBS_REDUCED).toBe('No jobs yet. Choose work on the computer.');
  });
});

describe('openAppNote', () => {
  it('tells Windows and Linux that the work goes on alone only while Axiboard is open', () => {
    expect(openAppNote('pr', 'win32')).toBe('Works only while Axiboard is open.');
    expect(openAppNote('merge', 'linux')).toBe('Works only while Axiboard is open.');
    expect(OPEN_APP_NOTE_SHOWN_ON).toEqual(['win32', 'linux']);
  });

  it('says nothing on a Mac, or where the work does not start alone', () => {
    expect(openAppNote('pr', 'darwin')).toBeNull();
    expect(openAppNote('assisted', 'win32')).toBeNull();
    expect(openAppNote('manual', 'linux')).toBeNull();
  });

  it('says nothing while the platform is not known: on a Mac it would not be true', () => {
    expect(openAppNote('pr', undefined)).toBeNull();
    expect(openAppNote('merge', undefined)).toBeNull();
  });
});
