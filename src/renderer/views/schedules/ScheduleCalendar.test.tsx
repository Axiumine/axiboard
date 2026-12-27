// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The calendar of scheduled tasks on the page: the month and its days, what the chosen day lists, how it moves between
// months, what a task chosen does, and how it closes.
import { cleanup, fireEvent } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { showScheduleCalendar } from './ScheduleCalendar';
import { must } from '../../../../testing/must';

// Tuesday 15 December 2026, 10:00.
const NOW = new Date(2026, 11, 15, 10, 0, 0).getTime();
const at = (month: number, day: number, hour: number): string => new Date(2026, month - 1, day, hour, 0).toISOString();
const SCHEDULES = [
  { id: 'a', name: 'Digest', every: 'once', runAt: at(12, 24, 9) },
  { id: 'b', name: 'Release notes', every: 'once', runAt: at(12, 24, 15) },
  { id: 'c', name: 'Backup', every: 'once', runAt: at(12, 24, 20) },
  { id: 'd', name: 'Cleanup', every: 'once', runAt: at(12, 24, 22) },
  { id: 'e', name: 'Old', every: 'once', runAt: at(12, 10, 8), lastRunAt: at(12, 10, 8) },
  { id: 'f', name: 'Lost', every: 'once', runAt: at(12, 12, 8) },
  { id: 'g', name: 'Poll', every: '15m' },
  { id: 'h', name: 'January', every: 'once', runAt: new Date(2027, 0, 20, 9).toISOString() },
];

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

const el = (id: string): HTMLElement => must(document.getElementById(id));
const cell = (key: string): HTMLElement => must(document.querySelector<HTMLElement>(`[data-day="${key}"]`));
const rows = (): string[] => [...document.querySelectorAll('.sc-row')].map((r) => r.textContent);

function open(extra: Partial<Parameters<typeof showScheduleCalendar>[0]> = {}) {
  const onOpen = vi.fn();
  showScheduleCalendar({ schedules: SCHEDULES, title: 'Demo', onOpen, now: () => NOW, ...extra });
  return onOpen;
}

test('it opens on the month of today, with the weekday names, the days and the title', () => {
  open();
  expect(document.querySelector('.schedule-calendar h3')?.textContent).toBe('Scheduled tasks — Demo');
  expect(el('sc-month').textContent).toBe(new Date(2026, 11, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }));
  expect(document.querySelectorAll('.sc-weekdays span')).toHaveLength(7);
  expect(document.querySelectorAll('.sc-day')).toHaveLength(35);
  expect(cell('2026-12-15').className).toContain('sc-day--today');
  expect(cell('2026-12-15').className).toContain('sc-day--chosen');
  expect(cell('2026-11-30').className).toContain('sc-day--outside');
});

test('a day shows its first three tasks and says how many more', () => {
  open();
  const day = cell('2026-12-24');
  expect([...day.querySelectorAll('.sc-chip')].map((c) => c.textContent)).toEqual(['Poll', 'Digest', 'Release notes']);
  expect(day.querySelector('.sc-more')?.textContent).toBe('+2 more');
  expect(cell('2026-12-10').querySelector('.sc-chip')?.className).toContain('sc-chip--done');
  expect(cell('2026-12-12').querySelector('.sc-chip')?.className).toContain('sc-chip--missed');
  expect(cell('2026-12-23').querySelector('.sc-more')).toBeNull();
});

test('the chosen day lists its tasks, with the time or how often, and the state', () => {
  open();
  expect(el('sc-day-panel').textContent).toContain(new Date(2026, 11, 15).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }));
  expect(rows()).toEqual(['every 15 minutesPollplanned']);
  fireEvent.click(cell('2026-12-24'));
  const time = (hour: number): string => new Date(2026, 11, 24, hour).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  expect(rows()).toEqual(['every 15 minutesPollplanned', `${time(9)}Digestplanned`, `${time(15)}Release notesplanned`, `${time(20)}Backupplanned`, `${time(22)}Cleanupplanned`]);
  expect(cell('2026-12-24').className).toContain('sc-day--chosen');
  expect(cell('2026-12-15').className).not.toContain('sc-day--chosen');
  fireEvent.click(cell('2026-12-10'));
  expect(rows()[0]).toMatch(/Olddone$/);
  fireEvent.click(cell('2026-12-12'));
  expect(rows()[0]).toMatch(/Lostmissed$/);
  fireEvent.click(cell('2026-12-13'));
  expect(rows()).toEqual([]);
  expect(el('sc-day-panel').textContent).toContain('Nothing planned');
});

test('the arrows move by month, choosing the first day or today, and Today comes back', () => {
  open();
  fireEvent.click(el('sc-next'));
  expect(el('sc-month').textContent).toBe(new Date(2027, 0, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }));
  expect(cell('2027-01-01').className).toContain('sc-day--chosen');
  expect([...cell('2027-01-20').querySelectorAll('.sc-chip')].map((c) => c.textContent)).toEqual(['Poll', 'January']);
  fireEvent.click(el('sc-prev'));
  fireEvent.click(el('sc-prev'));
  expect(el('sc-month').textContent).toBe(new Date(2026, 10, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }));
  expect(cell('2026-11-01').className).toContain('sc-day--chosen');
  expect(rows()).toEqual([]);
  fireEvent.click(el('sc-next'));
  expect(cell('2026-12-15').className).toContain('sc-day--chosen');
  fireEvent.click(el('sc-next'));
  fireEvent.click(el('sc-today'));
  expect(el('sc-month').textContent).toBe(new Date(2026, 11, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }));
  expect(cell('2026-12-15').className).toContain('sc-day--chosen');
});

test('a task chosen from the list closes the calendar and is given to the caller', () => {
  const onOpen = open();
  fireEvent.click(cell('2026-12-24'));
  fireEvent.click(must([...document.querySelectorAll('.sc-row')].at(1)));
  expect(document.querySelector('.schedule-calendar')).toBeNull();
  expect(onOpen).toHaveBeenCalledTimes(1);
  expect(onOpen).toHaveBeenCalledWith(SCHEDULES[0]);
});

test('it says how many tasks are not shown, and nothing when all are', () => {
  open({ skipped: 2 });
  expect(el('sc-note').textContent).toBe('2 tasks are off or paused, and not shown.');
  cleanup();
  document.body.innerHTML = '';
  open({ skipped: 1 });
  expect(el('sc-note').textContent).toBe('1 task is off or paused, and not shown.');
  cleanup();
  document.body.innerHTML = '';
  open();
  expect(document.getElementById('sc-note')).toBeNull();
});

test('Close and Escape take the calendar off the page; other keys do not', () => {
  open();
  fireEvent.keyDown(document, { key: 'a' });
  expect(document.querySelector('.schedule-calendar')).not.toBeNull();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(document.querySelector('.schedule-calendar')).toBeNull();
  open();
  fireEvent.click(must(document.querySelector<HTMLElement>('.new-session-cancel-btn')));
  expect(document.querySelector('.schedule-calendar')).toBeNull();
});

test('without a clock of its own it reads the real one', () => {
  showScheduleCalendar({ schedules: [], title: 'Now', onOpen: vi.fn() });
  expect(el('sc-month').textContent).toBe(new Date().toLocaleDateString(undefined, { month: 'long', year: 'numeric' }));
  expect(document.querySelector('.sc-day--today')).not.toBeNull();
});
