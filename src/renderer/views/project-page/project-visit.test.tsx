// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which project the user is looking at (project-visit.ts), told to main when its page comes into view, once a minute while it
// stays there, and when it is left, hidden or closed.
// Run: npx vitest run src/renderer/views/project-page/project-visit.test.tsx
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { partly } from '../../../../testing/stand-in';

const api = { seeProject: vi.fn<typeof window.api.seeProject>() };
const page: { project: { id: string } | null; viewer: HTMLElement | null } = { project: null, viewer: null };
let visit: typeof import('./project-visit');
/** What main was told since the last look. */
const told = (): string[] => api.seeProject.mock.calls.splice(0).map(([id, isInView]) => `${id} ${isInView ? 'seen' : 'left'}`);
const drawn = async (): Promise<void> => {
  visit.followVisit();
  await Promise.resolve();
};

/** What the module of a test listens to: it ends with the test, as the page does. */
const listening: (() => void)[] = [];
function followListeners(target: Document | Window): void {
  const add = target.addEventListener.bind(target);
  vi.spyOn(target, 'addEventListener').mockImplementation((type: string, listener: EventListenerOrEventListenerObject) => {
    add(type, listener);
    listening.push(() => {
      target.removeEventListener(type, listener);
    });
  });
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  vi.resetAllMocks();
  followListeners(document);
  followListeners(window);
  api.seeProject.mockResolvedValue({ sinceAt: null });
  window.api = partly<typeof window.api>(api);
  Object.assign(page, { project: { id: 'p1' }, viewer: document.createElement('div') });
  visit = await import('./project-visit');
});
afterEach(() => {
  for (const stop of listening.splice(0)) stop();
  vi.useRealTimers();
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, 'api');
});

test('nobody is seen before the page says what it shows', async () => {
  await drawn();
  expect(told()).toEqual([]);
});

test('the visit follows the page: into view, to another project, hidden, and back; a page drawn again tells nothing', async () => {
  visit.installProjectVisit({ project: () => page.project, viewer: () => page.viewer });
  await drawn();
  await drawn();
  expect(told()).toEqual(['p1 seen']);
  page.project = { id: 'p2' };
  await drawn();
  expect(told()).toEqual(['p1 left', 'p2 seen']);
  page.viewer?.style.setProperty('display', 'none');
  await drawn();
  expect(told()).toEqual(['p2 left']);
  page.viewer?.style.removeProperty('display');
  await drawn();
  expect(told()).toEqual(['p2 seen']);
  page.project = null;
  await drawn();
  expect(told()).toEqual(['p2 left']);
  Object.assign(page, { project: { id: 'p3' }, viewer: null });
  await drawn();
  expect(told()).toEqual([]);
});

test('a change of tab, which hides the page and shows it again at once, is no end of the visit', async () => {
  visit.installProjectVisit({ project: () => page.project, viewer: () => page.viewer });
  await drawn();
  told();
  page.viewer?.style.setProperty('display', 'none');
  visit.followVisit();
  page.viewer?.style.removeProperty('display');
  visit.followVisit();
  await Promise.resolve();
  expect(told()).toEqual([]);
});

test('it is told again each minute while it stays in view, and not once it is not', async () => {
  visit.installProjectVisit({ project: () => page.project, viewer: () => page.viewer });
  await drawn();
  told();
  vi.advanceTimersByTime(120_000);
  expect(told()).toEqual(['p1 seen', 'p1 seen']);
  // A page that changed with no draw heard of is found by the next minute.
  page.project = { id: 'p2' };
  vi.advanceTimersByTime(60_000);
  expect(told()).toEqual(['p1 left', 'p2 seen']);
  page.project = null;
  vi.advanceTimersByTime(120_000);
  expect(told()).toEqual(['p2 left']);
});

test('a window that is hidden or closed ends the visit; one that comes back begins another', async () => {
  let state: DocumentVisibilityState = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => state);
  visit.installProjectVisit({ project: () => page.project, viewer: () => page.viewer });
  await drawn();
  told();
  for (const [next, says] of [
    ['hidden', 'p1 left'],
    ['visible', 'p1 seen'],
  ] as const) {
    state = next;
    document.dispatchEvent(new Event('visibilitychange'));
    await Promise.resolve();
    expect(told()).toEqual([says]);
  }
  window.dispatchEvent(new Event('pagehide'));
  expect(told()).toEqual(['p1 left']);
});

test('an answer that fails is not for the user, and a page without the call says nothing', async () => {
  api.seeProject.mockRejectedValue(new Error('main is busy'));
  visit.installProjectVisit({ project: () => page.project, viewer: () => page.viewer });
  await drawn();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(told()).toEqual(['p1 seen', 'p1 seen']);
  window.api = partly<typeof window.api>({});
  page.project = { id: 'p2' };
  await drawn();
  expect(told()).toEqual([]);
});
