// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Start from" in the dialog of a new scheduled task: what a template fills, what it never replaces, where it sets no
// condition, and where the control is not offered.
import { cleanup, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Mock } from 'vitest';
import { fieldsOf } from '../../../common/unknown-values';

vi.mock('./schedules-model', async (orig) => ({ ...(await orig<object>()), refreshSchedules: vi.fn(), deleteScheduleFlow: vi.fn() }));

import { showScheduleDialog } from './ScheduleDialog';
import { canBeChecked, TEMPLATES } from './templates';
import { instance, must } from '../../../../testing/must';

type Fn = Mock<(...args: unknown[]) => unknown>;
type DialogApi = Record<'getHarnesses' | 'getScheduleContext' | 'getEffectiveSettings' | 'getSetting' | 'createSchedule' | 'testScheduleCheck', Fn>;
/** The window.api of the test's page. */
let page: DialogApi;

const READABLE = { starts: false, lines: ['Would not start: first look, nothing to compare yet'] };
const UNREADABLE = { starts: false, lines: ['Would not start: could not check: no GitHub or GitLab remote'] };
const ASKS = 'It asks the agent to change nothing. This is an instruction, not a block: the session settings below decide what it may do.';
const OWN = 'The prompt is not the template’s as written: check what it asks the agent to do. The session settings below decide what it may do.';

beforeEach(() => {
  page = {
    getHarnesses: vi.fn().mockResolvedValue([]),
    getScheduleContext: vi.fn().mockResolvedValue({ target: { projectPath: '/work/demo' }, runtime: 'claude' }),
    getEffectiveSettings: vi.fn().mockResolvedValue({}),
    getSetting: vi.fn().mockResolvedValue({}),
    createSchedule: vi.fn().mockResolvedValue({}),
    testScheduleCheck: vi.fn().mockResolvedValue(READABLE),
  };
  Object.assign(window, { api: page });
});

afterEach(() => {
  // Every dialog closes with its key listener, else the next test's keys reach it.
  fireEvent.keyDown(document, { key: 'Escape' });
  cleanup();
  document.body.innerHTML = '';
  Reflect.deleteProperty(window, 'api');
});

const el = (id: string): HTMLElement => must(document.getElementById(id));
const inp = (id: string): HTMLInputElement => instance(el(id), HTMLInputElement);
const area = (): HTMLTextAreaElement => instance(el('sd-prompt'), HTMLTextAreaElement);
const create = (): HTMLButtonElement => instance(must([...document.querySelectorAll('button')].find(b => b.textContent === 'Create')), HTMLButtonElement);
const every = (): string | undefined => document.querySelector<HTMLElement>('.sd-preset.selected[data-every]')?.dataset.every;
const note = (): string => el('sd-template-note').textContent;
const pick = (id: string): void => { fireEvent.change(el('sd-template'), { target: { value: id } }); };
const type = (id: string, value: string): void => { fireEvent.change(el(id), { target: { value } }); };
const template = (id: string) => must(TEMPLATES.find(t => t.id === id));
const settled = (): Promise<void> => vi.waitFor(() => expect(create().disabled).toBe(false));

/** The dialog with its settings read, so that it can save. */
async function open(options: Parameters<typeof showScheduleDialog>[0] = { cwd: '/work/demo' }): Promise<void> {
  showScheduleDialog(options);
  await vi.waitFor(() => expect(instance(el('sd-config-mode'), HTMLSelectElement).disabled).toBe(false));
  await vi.waitFor(() => expect(page.getSetting).toHaveBeenCalled());
}

/** What a click on Create sends. */
async function saved(): Promise<Record<string, unknown>> {
  await settled();
  fireEvent.click(create());
  await vi.waitFor(() => expect(page.createSchedule).toHaveBeenCalled());
  return fieldsOf(page.createSchedule.mock.calls[0]?.[0]);
}

test('a new task offers Blank and three templates, and nothing is filled or saved until one is chosen', async () => {
  await open();
  await vi.waitFor(() => el('sd-template'));
  expect([...el('sd-template').querySelectorAll('option')].map(o => o.textContent)).toEqual(['Blank', 'Morning triage', 'Review pull requests', 'Look into failed checks']);
  expect(document.getElementById('sd-template-note')).toBeNull();
  expect(inp('sd-name').value).toBe('');
  expect(page.createSchedule).not.toHaveBeenCalled();
});

test('"Morning triage" fills weekdays at 9 with no condition, and needs no look at the folder', async () => {
  await open();
  await vi.waitFor(() => el('sd-template'));
  pick('triage');
  expect(note()).toBe(ASKS);
  expect(await saved()).toMatchObject({ name: 'Morning triage', prompt: template('triage').prompt, every: 'weekdays', atHour: 9, atMinute: 0, condition: null });
  expect(page.testScheduleCheck).not.toHaveBeenCalled();
});

test('a template that waits for news fills every hour and its condition, once the folder can be checked', async () => {
  await open();
  await vi.waitFor(() => el('sd-template'));
  let answer: (value: unknown) => void = () => {};
  page.testScheduleCheck.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
  pick('review');
  expect(create().disabled).toBe(true);
  expect(note()).toBe(`${ASKS} Checking what can be watched here…`);
  fireEvent.keyDown(document, { key: 'Enter', ctrlKey: true });
  answer(READABLE);
  await settled();
  expect(page.createSchedule).not.toHaveBeenCalled();
  expect(page.testScheduleCheck).toHaveBeenCalledWith({ cwd: '/work/demo', cli: null, scheduleId: null, condition: template('review').condition });
  expect(note()).toBe(ASKS);
  expect(await saved()).toMatchObject({ name: 'Review pull requests', every: 'hour', atMinute: 0, condition: { commits: false, checks: false, pulls: true, command: null } });
});

test('another template, or Blank, replaces what a template filled', async () => {
  await open();
  await vi.waitFor(() => el('sd-template'));
  pick('review');
  await settled();
  pick('checks');
  await settled();
  expect(inp('sd-name').value).toBe('Look into failed checks');
  expect(area().value).toBe(template('checks').prompt);
  expect(inp('sd-on-checks').checked).toBe(true);
  expect(inp('sd-on-pulls').checked).toBe(false);
  pick('');
  expect(document.getElementById('sd-template-note')).toBeNull();
  expect([inp('sd-name').value, area().value, every()]).toEqual(['', '', 'day']);
  expect(document.getElementById('sd-on-checks')).toBeNull();
});

test('what the user wrote or set is never replaced; a field left empty is filled', async () => {
  await open();
  await vi.waitFor(() => el('sd-template'));
  type('sd-name', 'Mine');
  pick('triage');
  expect(area().value).toBe(template('triage').prompt);
  type('sd-time', '07:30');
  type('sd-prompt', '  ');
  pick('review');
  await settled();
  expect(area().value).toBe(template('review').prompt);
  expect([inp('sd-name').value, inp('sd-time').value, every()]).toEqual(['Mine', '07:30', 'weekdays']);
  fireEvent.click(inp('sd-on-commits'));
  type('sd-prompt', 'My own words');
  pick('');
  expect([inp('sd-name').value, area().value, inp('sd-on-commits').checked, inp('sd-on-pulls').checked]).toEqual(['Mine', 'My own words', true, true]);
});

test('the note says what the template asks only while the prompt is the template\'s', async () => {
  page.getSetting.mockResolvedValue({ scheduleConditions: false });
  await open();
  await vi.waitFor(() => el('sd-template'));
  type('sd-prompt', 'Fix the failing test, commit and push');
  fireEvent.click(must(document.querySelector('.sd-preset[data-every="hour"]')));
  pick('review');
  expect(note()).toBe(`${OWN} Conditions are off in Settings › Features, so the template adds no condition.`);
  expect(every()).toBe('hour');
  type('sd-prompt', '');
  pick('triage');
  expect(note()).toBe(ASKS);
  type('sd-prompt', `${template('triage').prompt} Then push.`);
  expect(note()).toBe(OWN);
  type('sd-prompt', template('triage').prompt);
  expect(note()).toBe(ASKS);
});

test('the first field stays the first div of the dialog, and a long title can be read whole', async () => {
  await open({ cwd: '/work/a-folder-with-a-rather-long-name' });
  await vi.waitFor(() => el('sd-template'));
  pick('triage');
  expect(must(document.querySelector('.schedule-dialog .settings-field:first-of-type')).contains(el('sd-name'))).toBe(true);
  const title = must(document.querySelector<HTMLElement>('.sd-head h3'));
  expect([title.textContent, title.title]).toEqual(Array<string>(2).fill('New scheduled task — work/a-folder-with-a-rather-long-name'));
});

test('the prompts hold however often the task runs, and say how to read what is not on this computer', () => {
  const review = template('review').prompt;
  expect(review).toContain('in the last 3 days, the most recently updated first, at most 10');
  expect(review).not.toMatch(/last \d+ hours/);
  expect(review).toContain('"gh pr diff <number>" or "glab mr diff <number>"');
  expect(review).toContain('may be of another branch or out of date');
  expect(template('triage').prompt).toContain('you saw only the commits already on this computer');
  const checks = template('checks').prompt;
  for (const command of ['gh run view <run-id> --log-failed', 'glab ci trace <job-id>', 'at most 5 failures']) expect(checks).toContain(command);
});

test('a folder that cannot be checked gets no condition and once a day, also when the check fails', async () => {
  page.testScheduleCheck.mockResolvedValueOnce(UNREADABLE).mockResolvedValueOnce({ error: 'Project not found' }).mockRejectedValueOnce(new Error('down'));
  await open();
  await vi.waitFor(() => el('sd-template'));
  for (const id of ['review', 'checks', 'review']) {
    pick(id);
    await settled();
    expect(note()).toBe(`${ASKS} GitHub or GitLab cannot be checked here, so the template adds no condition.`);
    expect(every()).toBe('day');
  }
  expect(await saved()).toMatchObject({ name: 'Review pull requests', every: 'day', atHour: 9, condition: null });
});

test('a late answer about a template no longer chosen changes nothing', async () => {
  await open();
  await vi.waitFor(() => el('sd-template'));
  let answer: (value: unknown) => void = () => {};
  page.testScheduleCheck.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
  pick('review');
  pick('triage');
  answer(UNREADABLE);
  await settled();
  expect([every(), note()]).toEqual(['weekdays', ASKS]);
});

test('moving the task to another track looks again at what can be checked there', async () => {
  page.testScheduleCheck.mockResolvedValueOnce(UNREADABLE);
  await open({ projectId: 'p1', project: { id: 'p1', name: 'Demo', status: 'active', tracks: [{ id: 't1', name: 'Web', status: 'active' }] } });
  await vi.waitFor(() => el('sd-template'));
  type('sd-track', 't1');
  expect(page.testScheduleCheck).not.toHaveBeenCalled();
  type('sd-track', '');
  pick('review');
  await settled();
  expect(every()).toBe('day');
  type('sd-track', 't1');
  await settled();
  expect(page.testScheduleCheck).toHaveBeenLastCalledWith(expect.objectContaining({ projectId: 'p1', trackId: 't1' }));
  expect([every(), inp('sd-on-pulls').checked, note()]).toEqual(['hour', true, ASKS]);
});

test('with Conditions off a template sets none, starts once a day and checks nothing', async () => {
  page.getSetting.mockResolvedValue({ scheduleConditions: false });
  await open();
  await vi.waitFor(() => el('sd-template'));
  pick('checks');
  expect(note()).toBe(`${ASKS} Conditions are off in Settings › Features, so the template adds no condition.`);
  const sent = await saved();
  expect(sent).toMatchObject({ name: 'Look into failed checks', every: 'day' });
  expect(sent).not.toHaveProperty('condition');
  expect(page.testScheduleCheck).not.toHaveBeenCalled();
});

test('with Templates off, on a task being edited and on one that starts from a draft, there is only the title', async () => {
  const task = { id: 's1', name: 'Review', prompt: 'x', every: 'day', enabled: true, cwd: '/work/demo' };
  for (const [settings, options] of [
    [{ scheduleTemplates: false }, { cwd: '/work/demo' }],
    [{}, { schedule: task }],
    [{}, { cwd: '/work/demo', draft: { name: 'Review of the harness', prompt: 'y', every: 'week' } }],
  ] as const) {
    page.getSetting.mockClear().mockResolvedValue(settings);
    await open(options);
    await vi.waitFor(() => el('sd-run'));
    expect(document.getElementById('sd-template')).toBeNull();
    expect(document.querySelector('.sd-head')).toBeNull();
    cleanup();
    document.body.innerHTML = '';
  }
});

test('closing the dialog while the folder is checked leaves nothing behind', async () => {
  await open();
  await vi.waitFor(() => el('sd-template'));
  let answer: (value: unknown) => void = () => {};
  page.testScheduleCheck.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
  pick('review');
  fireEvent.keyDown(document, { key: 'Escape' });
  answer(UNREADABLE);
  await Promise.resolve();
  await Promise.resolve();
  expect(document.querySelector('.schedule-dialog')).toBeNull();
});

test('a test check is trusted only when it could read everything', () => {
  expect(canBeChecked({})).toBe(true);
  expect(canBeChecked({ starts: true, lines: ['Would start now: new commits', 'Could not check: the remote did not answer'] })).toBe(false);
});
