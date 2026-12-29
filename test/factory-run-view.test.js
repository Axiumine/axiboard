// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/factory-run-view.ts, which the phone and the terminal draw from.
const paths = require('../testing/paths');
const assert = require('node:assert/strict');
const { describe, it } = require('node:test');
const { defaultFactorySettings } = require(paths.file('shared/src/factory-settings'));
const { NO_JOBS_REDUCED, OPEN_APP_NOTE_SHOWN_ON, REDUCED_NOTE, REDUCED_MISSING, closesJob, emptyJobsText, factoryViews, fullStateOf, isFullState, openAppNote, pauseLine, reducedText, runView, shownView } = require(paths.file('shared/src/factory-run-view'));

const state = (over = {}) => ({
  projectId: 'p1',
  rev: '1',
  enabled: true,
  level: 'pr',
  paused: false,
  autopilot: false,
  running: 0,
  concurrency: 3,
  startedToday: 0,
  dailyJobs: 5,
  quota: null,
  jobs: [],
  settings: { ...defaultFactorySettings(), enabled: true },
  marks: [],
  folders: [],
  ...over,
});
describe('the full tab or the reduced one', () => {
  it('is the full one only when the computer offers the work items and the state holds the settings', () => {
    const full = state();
    assert.strictEqual(fullStateOf(true, full), full);
    assert.strictEqual(fullStateOf(false, full), null);
    assert.strictEqual(fullStateOf(true, state({ settings: undefined })), null);
    assert.strictEqual(fullStateOf(true, undefined), null);
  });
  it('puts Jobs and Settings in the bar, and the Timeline between them when the tab has one and the settings offer the Gantt view', () => {
    const settings = defaultFactorySettings();
    assert.deepStrictEqual(
      factoryViews(settings, false).map((view) => view.label),
      ['Jobs', 'Settings'],
    );
    assert.deepStrictEqual(
      factoryViews(settings, true).map((view) => view.key),
      ['jobs', 'timeline', 'settings'],
    );
    assert.deepStrictEqual(
      factoryViews({ ...settings, gantt: false }, true).map((view) => view.key),
      ['jobs', 'settings'],
    );
  });
  it('shows the view the user chose, Jobs when it is gone, and Jobs over the settings when a job was opened from another screen', () => {
    const views = factoryViews({ ...defaultFactorySettings(), gantt: false }, true);
    assert.strictEqual(shownView(views, 'settings', null), 'settings');
    assert.strictEqual(shownView(views, 'timeline', null), 'jobs');
    assert.strictEqual(shownView(views, 'settings', 'job-1'), 'jobs');
    assert.strictEqual(shownView(factoryViews(defaultFactorySettings(), true), 'timeline', 'job-1'), 'timeline');
  });
  it('tells a state with settings from one without', () => {
    assert.strictEqual(isFullState(state()), true);
    assert.strictEqual(isFullState(state({ settings: undefined })), false);
  });
  it('says what the reduced tab is for: a computer with no tab at all, or with the old one', () => {
    assert.strictEqual(reducedText(false), REDUCED_MISSING);
    assert.strictEqual(reducedText(true), REDUCED_NOTE);
    assert.strictEqual(REDUCED_MISSING, 'The computer does not offer the Factory tab. Update Axiboard on it.');
    assert.strictEqual(REDUCED_NOTE, 'The computer does not offer the full Factory tab. Update Axiboard on it.');
  });
});
describe('runView', () => {
  const full = (over = {}) => runView(state(over));
  it('says Idle when nothing runs and nothing holds the factory back', () => {
    assert.strictEqual(full().headline, 'Idle');
    assert.deepStrictEqual(full().chips, []);
  });
  it('says how many jobs run of how many may', () => {
    assert.strictEqual(full({ running: 1 }).headline, 'Running 1 of 3');
    assert.strictEqual(full({ running: 1 }).slots, 'Slots 1/3');
  });
  it('says why a pause holds the factory, with the words of the engine beside it', () => {
    const paused = full({ paused: true, settings: { ...defaultFactorySettings(), enabled: true, pausedWhy: 'Paused by Stop all.' } });
    assert.strictEqual(paused.headline, 'Paused');
    assert.deepStrictEqual(paused.chips, [{ key: 'paused', label: 'Paused', title: 'Paused by Stop all.', why: 'Paused by Stop all.' }]);
    assert.deepStrictEqual(paused.notes, ['Paused by Stop all.']);
  });
  it('names every other reason after the first, each with what the engine says of it', () => {
    const quota = { sessionPercent: 91, weekPercent: 12, resetsAt: null, pausedBy: 'quota' };
    const view = full({ paused: true, quota, waitingFor: 'resources' });
    assert.strictEqual(view.headline, 'Paused');
    assert.deepStrictEqual(view.notes, ['Paused: quota', 'Waiting for CPU or memory', 'The machine is busy: a new stage starts when it has room.']);
  });
  it('says a pause by the quota, and the machine that has no room', () => {
    const quota = { sessionPercent: 91, weekPercent: 12, resetsAt: null, pausedBy: 'quota' };
    assert.strictEqual(full({ quota }).headline, 'Paused: quota');
    const busy = full({ waitingFor: 'resources', resources: { load: 3.2, cpus: 4, freeMb: 300 } });
    assert.strictEqual(busy.headline, 'Waiting for CPU or memory');
    assert.match(busy.chips[0]?.title, /Load 3.2 on 4 CPUs/);
  });
  it('says the quota, the day, and the providers that take no new stage', () => {
    const view = full({
      quota: { sessionPercent: 42, weekPercent: 10, resetsAt: null, pausedBy: null },
      startedToday: 2,
      providerPause: { codex: { reason: 'login' }, opencode: { reason: 'quota used up', until: '2026-12-20T18:00:00.000Z' } },
    });
    assert.strictEqual(view.quota, 'Quota 5h 42% · week 10%');
    assert.strictEqual(view.today, 'Today 2/5 jobs');
    assert.deepStrictEqual(view.providerPauses, [
      { key: 'codex', text: 'Codex paused: login' },
      { key: 'opencode', text: 'OpenCode paused: quota used up', until: '2026-12-20T18:00:00.000Z' },
    ]);
  });
  it('names the level of autonomy with its description, whatever the jobs merged so far', () => {
    const view = full({ mergedCount: 4 });
    assert.strictEqual(view.autonomy, 'assisted');
    assert.strictEqual(view.autonomyLabel, 'L1 Assisted');
    assert.match(view.autonomyNote, /goes on by itself to the pull request/);
    assert.ok(!('mergeLock' in view));
  });
  it('shows the pause button as Resume while paused, and Stop all only while a job runs', () => {
    assert.strictEqual(full().pauseLabel, 'Pause');
    assert.strictEqual(full({ paused: true }).pauseLabel, 'Resume');
    assert.strictEqual(full().canStop, false);
    assert.strictEqual(full({ running: 2 }).canStop, true);
  });
});
describe('the line of a provider pause', () => {
  it('says until when the pause lasts, as the desktop does when the pointer rests on its chip, and nothing more when the engine does not know', () => {
    assert.strictEqual(pauseLine({ key: 'codex', text: 'Codex paused: login' }), 'Codex paused: login');
    const until = '2026-12-20T18:00:00.000Z';
    assert.strictEqual(pauseLine({ key: 'opencode', text: 'OpenCode paused: quota used up', until }), `OpenCode paused: quota used up (until ${new Date(until).toLocaleString()})`);
  });
});
describe('the bar of views while a job is open', () => {
  it('leaves the job on a narrow screen, where it takes the tab, so a button of the bar always shows its view', () => {
    assert.deepStrictEqual(
      ['jobs', 'timeline', 'settings'].map((view) => closesJob(view, false)),
      [true, true, true],
    );
  });
  it('keeps the job beside the list or the Timeline on a wide one, and leaves it for the settings', () => {
    assert.deepStrictEqual(
      ['jobs', 'timeline', 'settings'].map((view) => closesJob(view, true)),
      [false, false, true],
    );
  });
});
describe('what the jobs say when there are none', () => {
  it('points to Run the queue only where the tab has that button', () => {
    assert.strictEqual(emptyJobsText(true), 'No jobs yet. Choose work with Run the queue.');
    assert.strictEqual(emptyJobsText(false), NO_JOBS_REDUCED);
    assert.strictEqual(NO_JOBS_REDUCED, 'No jobs yet. Choose work on the computer.');
  });
});
describe('openAppNote', () => {
  it('tells Windows and Linux that the work goes on alone only while Axiboard is open', () => {
    assert.strictEqual(openAppNote('pr', 'win32'), 'Works only while Axiboard is open.');
    assert.strictEqual(openAppNote('merge', 'linux'), 'Works only while Axiboard is open.');
    assert.deepStrictEqual(OPEN_APP_NOTE_SHOWN_ON, ['win32', 'linux']);
  });
  it('says nothing on a Mac, or where the work does not start alone', () => {
    assert.strictEqual(openAppNote('pr', 'darwin'), null);
    assert.strictEqual(openAppNote('assisted', 'win32'), null);
    assert.strictEqual(openAppNote('manual', 'linux'), null);
  });
  it('says nothing while the platform is not known: on a Mac it would not be true', () => {
    assert.strictEqual(openAppNote('pr', undefined), null);
    assert.strictEqual(openAppNote('merge', undefined), null);
  });
});

describe('the pauses of the providers', () => {
  it('leave out one this app does not know, and one that holds nothing', () => {
    const providerPause = { other: { reason: 'x' }, codex: undefined, opencode: { reason: 'login' } };
    assert.deepStrictEqual(runView(state({ providerPause })).providerPauses, [{ key: 'opencode', text: 'OpenCode paused: login' }]);
  });
});
