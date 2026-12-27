// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scheduled task dialog's "Once" choice: a date and time field, what it saves (the instant, in UTC), what it says of the
// next run, and how it starts for a new task and for one that ran.
import { cleanup, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Mock } from 'vitest';
import { fieldsOf } from '../../../common/unknown-values';

const stubs = vi.hoisted(() => ({ refreshSchedules: vi.fn(), deleteScheduleFlow: vi.fn() }));
vi.mock('./schedules-model', async (orig) => ({ ...(await orig<object>()), refreshSchedules: stubs.refreshSchedules, deleteScheduleFlow: stubs.deleteScheduleFlow }));

import { showScheduleDialog } from './ScheduleDialog';
import { instance, must } from '../../../../testing/must';

type Fn = Mock<(...args: unknown[]) => unknown>;
type DialogApi = Record<'getHarnesses' | 'getScheduleContext' | 'getEffectiveSettings' | 'createSchedule' | 'updateSchedule', Fn>;
/** The window.api of the test's page. */
let page: DialogApi;

beforeEach(() => {
  stubs.refreshSchedules.mockReset();
  page = {
    getHarnesses: vi.fn().mockResolvedValue([{ id: 'claude', label: 'Claude', enabled: true }]),
    getScheduleContext: vi.fn().mockResolvedValue({ target: { projectPath: '/work/demo' }, runtime: 'claude' }),
    getEffectiveSettings: vi.fn().mockResolvedValue({}),
    createSchedule: vi.fn().mockResolvedValue({}),
    updateSchedule: vi.fn().mockResolvedValue({}),
  };
  Object.assign(window, { api: page });
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  Reflect.deleteProperty(window, 'api');
  vi.useRealTimers();
});

const el = (id: string): HTMLElement => must(document.getElementById(id));
const inp = (id: string): HTMLInputElement => instance(el(id), HTMLInputElement);
const preset = (every: string): HTMLElement => must(document.querySelector<HTMLElement>(`[data-every="${every}"]`));
const ready = async (): Promise<void> => {
  await vi.waitFor(() => expect(instance(el('sd-config-mode'), HTMLSelectElement).disabled).toBe(false));
};

const DAY = 24 * 60 * 60 * 1000;
/** A local date-time field value ("2026-12-24T09:30") for an instant. */
const field = (ms: number): string => {
  const d = new Date(ms);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

test('Once is offered last, shows the date field and nothing else of the time row, and asks to catch up', async () => {
  showScheduleDialog({ cwd: '/work/demo' });
  await ready();
  const every = [...document.querySelectorAll('#sd-presets .sd-preset')].map((b) => instance(b, HTMLElement).dataset.every);
  expect(every.at(-1)).toBe('once');
  expect(el('sd-runat-wrap').hidden).toBe(true);
  expect(inp('sd-catchup').checked).toBe(false);
  fireEvent.click(preset('once'));
  expect(preset('once').className).toContain('selected');
  expect(el('sd-time-row').hidden).toBe(false);
  expect(el('sd-runat-wrap').hidden).toBe(false);
  expect(el('sd-time-wrap').hidden).toBe(true);
  expect(el('sd-minute-wrap').hidden).toBe(true);
  expect(inp('sd-catchup').checked).toBe(true);
  expect(inp('sd-runat').value).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:00$/);
  expect(Date.parse(inp('sd-runat').value)).toBeGreaterThan(Date.now());
  expect(el('sd-when-desc').textContent).toMatch(/^once on /);
});

test('a draft fills in a new schedule, which the user can still change', async () => {
  showScheduleDialog({ projectId: 'p1', draft: { name: 'Review of the harness', prompt: '/review-sessions', every: 'week' } });
  await ready();
  expect(inp('sd-name').value).toBe('Review of the harness');
  expect(instance(el('sd-prompt'), HTMLTextAreaElement).value).toBe('/review-sessions');
  expect(preset('week').className).toContain('selected');
  fireEvent.click(preset('day'));
  expect(preset('week').className).not.toContain('selected');
});

test('a new one-shot is saved with the instant of the date in the field, and no other timing field', async () => {
  showScheduleDialog({ cwd: '/work/demo' });
  await ready();
  const at = Date.now() + 3 * DAY;
  fireEvent.change(inp('sd-name'), { target: { value: 'Digest' } });
  fireEvent.change(el('sd-prompt'), { target: { value: 'Write it.' } });
  fireEvent.click(preset('once'));
  fireEvent.input(inp('sd-runat'), { target: { value: field(at) } });
  fireEvent.click(must(document.querySelector<HTMLElement>('.new-session-start-btn')));
  await vi.waitFor(() => expect(page.createSchedule).toHaveBeenCalled());
  const spec = fieldsOf(page.createSchedule.mock.calls[0]?.[0]);
  expect(spec).toMatchObject({ name: 'Digest', every: 'once', atHour: null, atMinute: null, weekday: null, cron: null, catchUp: true, cwd: '/work/demo' });
  expect(spec.runAt).toBe(new Date(Math.floor(at / 60000) * 60000).toISOString());
});

test('a field with no date saves no date, for main to refuse', async () => {
  showScheduleDialog({ cwd: '/work/demo' });
  await ready();
  fireEvent.click(preset('once'));
  fireEvent.input(inp('sd-runat'), { target: { value: '' } });
  fireEvent.change(inp('sd-name'), { target: { value: 'Digest' } });
  fireEvent.click(must(document.querySelector<HTMLElement>('.new-session-start-btn')));
  await vi.waitFor(() => expect(page.createSchedule).toHaveBeenCalled());
  expect(fieldsOf(page.createSchedule.mock.calls[0]?.[0]).runAt).toBeNull();
});

test('a one-shot that is waiting opens on its date and says when it runs; one that ran says done, one that went by says missed', async () => {
  const at = Date.now() + 2 * DAY;
  const waiting = { id: 's1', name: 'Once', prompt: 'x', every: 'once', runAt: new Date(at).toISOString(), enabled: true, catchUp: false, cwd: '/work/demo', lastRunAt: null };
  showScheduleDialog({ schedule: waiting });
  await ready();
  expect(preset('once').className).toContain('selected');
  expect(inp('sd-runat').value).toBe(field(Math.floor(at / 60000) * 60000));
  expect(el('sd-next').textContent).toMatch(/\S/);
  expect(el('sd-next').textContent).not.toMatch(/done|missed/);
  cleanup();
  document.body.innerHTML = '';

  const ran = { ...waiting, runAt: new Date(Date.now() - DAY).toISOString(), lastRunAt: new Date(Date.now() - DAY + 1000).toISOString() };
  showScheduleDialog({ schedule: ran });
  await ready();
  expect(el('sd-next').textContent).toBe('done');
  fireEvent.input(inp('sd-runat'), { target: { value: field(Date.now() + DAY) } });
  expect(el('sd-next').textContent).not.toBe('done');
  cleanup();
  document.body.innerHTML = '';

  showScheduleDialog({ schedule: { ...ran, lastRunAt: null } });
  await ready();
  expect(el('sd-next').textContent).toBe('missed');
});

test('an edited one-shot keeps its catch-up choice and is saved with its date', async () => {
  const at = Date.now() + 2 * DAY;
  showScheduleDialog({ schedule: { id: 's1', name: 'Once', prompt: 'x', every: 'once', runAt: new Date(at).toISOString(), enabled: true, catchUp: false, cwd: '/work/demo' } });
  await ready();
  fireEvent.click(preset('day'));
  fireEvent.click(preset('once'));
  expect(inp('sd-catchup').checked).toBe(false);
  fireEvent.click(must(document.querySelector<HTMLElement>('.new-session-start-btn')));
  await vi.waitFor(() => expect(page.updateSchedule).toHaveBeenCalled());
  expect(page.updateSchedule.mock.calls[0]?.[0]).toBe('s1');
  expect(page.updateSchedule.mock.calls[0]?.[1]).toMatchObject({ every: 'once', runAt: new Date(Math.floor(at / 60000) * 60000).toISOString(), catchUp: false });
});
