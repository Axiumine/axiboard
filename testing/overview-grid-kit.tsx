// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's Overview on a page the test measures, for the tests of its grid and of its editor: jsdom draws nothing, so
// where things are, what is in sight, the frames and the time are the test's, and so is the main process.
//
// The editor starts at the left and top of the window. Its grid scrolls in a view from 300 to the editor's right and from
// 100 to 600, and starts 60 px under the top of what is scrolled: a column is 100 px and a row 40.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { RenderResult } from '@testing-library/react';
import type { ReactElement } from 'react';
import { vi } from 'vitest';
import type { SourceAnswer, SourceName } from '../shared/src/overview/sources';
import type { Placed } from '../shared/src/overview/types';
import type { OverviewLayoutDto } from '../shared/src/remote/dto-overview';
import type { WindowApi } from '../src/common/ipc/types';
import { closeEdit, unsavedEdits } from '../src/renderer/views/overview/edit/open-edits';
import { OverviewGrid } from '../src/renderer/views/overview/OverviewGrid';
import { NOW } from '../src/renderer/views/overview/overview.scenarios';
import type { PProject } from '../src/renderer/views/projects/types';
import { partly, unchecked } from './stand-in';
import { query } from './test-dom';

/** How the page is now. */
export const page = {
  width: 1500,
  /** A session, or the settings, is over the Overview. */
  isCovered: false,
  isReduced: false,
  /** The app can be seen. */
  isVisible: true,
  /** How far the grid of the editor can scroll. */
  scrollable: 1000,
};

const VIEW = { left: 300, top: 100, bottom: 600 };
const BOARD = { left: 328, top: 160, width: 1188 };
export const COLUMN = 100;
export const ROW = 40;

const rect = (left: number, top: number, right: number, bottom: number): DOMRect => new DOMRect(left, top, right - left, bottom - top);

function rectOf(element: Element): DOMRect {
  if (element.matches('.ov-e-stage')) return rect(VIEW.left, VIEW.top, page.width, VIEW.bottom);
  if (!element.matches('.ov-e-board')) return rect(0, 0, page.width, 700);
  const top = BOARD.top - (element.closest('.ov-e-stage')?.scrollTop ?? 0);
  return rect(BOARD.left, top, BOARD.left + BOARD.width, top + 400);
}

/** The middle of a cell of the editor's grid, scrolled by nothing. */
export const cellAt = (column: number, row: number): { x: number; y: number } => ({ x: BOARD.left + (column + 0.5) * COLUMN, y: BOARD.top + (row + 0.5) * ROW });

const scrolls = new WeakMap<Element, number>();
/** Every `scrollTo` asked for, the last one at the end. */
export const scrolledTo: ScrollToOptions[] = [];

function measured(): void {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return rectOf(this);
  });
  vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(() => unchecked<DOMRectList>(page.isCovered ? [] : [rect(0, 0, 1, 1)]));
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(VIEW.bottom - VIEW.top);
  vi.spyOn(Element.prototype, 'scrollTop', 'get').mockImplementation(function (this: Element) {
    return scrolls.get(this) ?? 0;
  });
  vi.spyOn(Element.prototype, 'scrollTop', 'set').mockImplementation(function (this: Element, to: number) {
    scrolls.set(this, Math.max(0, Math.min(page.scrollable, to)));
  });
  vi.stubGlobal('matchMedia', (words: string) => ({ matches: words === '(prefers-reduced-motion: reduce)' && page.isReduced }));
  Object.assign(Element.prototype, {
    scrollTo(this: Element, to: ScrollToOptions) {
      scrolledTo.push(to);
      this.scrollTop = to.top ?? 0;
    },
  });
}

const resizes = new Set<(width: number) => void>();
const sights = new Set<{ tell: (id: string, isIntersecting: boolean) => void; watches: (id: string) => boolean }>();

class Resizes {
  readonly #tell: (width: number) => void;

  constructor(callback: (entries: { contentRect: { width: number } }[]) => void) {
    this.#tell = (width) => {
      callback([{ contentRect: { width } }]);
    };
  }

  observe(): void {
    resizes.add(this.#tell);
  }
  disconnect(): void {
    resizes.delete(this.#tell);
  }
}

class Sights {
  readonly #cards = new Set<Element>();
  readonly #one: { tell: (id: string, isIntersecting: boolean) => void; watches: (id: string) => boolean };

  constructor(callback: (entries: { target: Element; isIntersecting: boolean }[]) => void) {
    const cardOf = (id: string): Element | undefined => [...this.#cards].find((card) => card.getAttribute('data-widget') === id);
    this.#one = {
      watches: (id) => cardOf(id) !== undefined,
      tell: (id, isIntersecting) => {
        const target = cardOf(id);
        if (target) callback([{ target, isIntersecting }]);
      },
    };
  }

  observe(card: Element): void {
    this.#cards.add(card);
    sights.add(this.#one);
  }

  disconnect(): void {
    sights.delete(this.#one);
  }
}

/** The page gets this width; 0 while its tab is not the one in front. */
export function resize(width: number): void {
  page.width = width;
  act(() => {
    for (const tell of [...resizes]) tell(width);
  });
}

/** These widgets come in sight, or go out of it. */
export function inSight(ids: readonly string[], isInSight = true): void {
  act(() => {
    for (const { tell } of [...sights]) for (const id of ids) tell(id, isInSight);
  });
}

export const isWatched = (id: string): boolean => [...sights].some(({ watches }) => watches(id));

/** The app is hidden, or can be seen again. */
export function showApp(isVisible: boolean): void {
  page.isVisible = isVisible;
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

const listeners = { layout: new Set<(id: string | null) => void>(), sources: new Set<(id: string | null, names: SourceName[]) => void>(), close: new Set<() => void>() };

function listen<T>(to: Set<T>): (callback: T) => () => void {
  return (callback) => {
    to.add(callback);
    return () => {
      to.delete(callback);
    };
  };
}

/** The main process: what it is asked, and what each test has it answer. */
export const main = {
  getOverviewLayout: vi.fn<WindowApi['getOverviewLayout']>(),
  saveOverviewLayout: vi.fn<WindowApi['saveOverviewLayout']>(),
  resetOverviewLayout: vi.fn<WindowApi['resetOverviewLayout']>(),
  /** No test here has a source give a value. */
  readOverviewSource: vi.fn<(projectId: string, source: SourceName, opts?: { force?: boolean }) => Promise<SourceAnswer<never>>>(),
  confirmUnsavedChanges: vi.fn<WindowApi['confirmUnsavedChanges']>(),
  setOverviewUnsaved: vi.fn<WindowApi['setOverviewUnsaved']>(),
  answerOverviewClose: vi.fn<WindowApi['answerOverviewClose']>(),
};

/** What the main process says by itself. */
export const says = {
  /** A layout was saved: that of a project, or the common one with null. */
  layoutChanged: (id: string | null): void => {
    act(() => {
      for (const hear of [...listeners.layout]) hear(id);
    });
  },
  sourceChanged: (id: string | null, names: SourceName[]): void => {
    act(() => {
      for (const hear of [...listeners.sources]) hear(id, names);
    });
  },
  closing: (): void => {
    act(() => {
      for (const hear of [...listeners.close]) hear();
    });
  },
};

/** What waits is done, and the timers that are due by then are over. */
export const pass = (ms = 0): Promise<void> =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

/** Before each test. */
export function setUp(): void {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  Object.assign(page, { width: 1500, isCovered: false, isReduced: false, isVisible: true, scrollable: 1000 });
  scrolledTo.length = 0;
  measured();
  vi.stubGlobal('ResizeObserver', Resizes);
  vi.stubGlobal('IntersectionObserver', Sights);
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => (page.isVisible ? 'visible' : 'hidden'));
  for (const spy of Object.values(main)) spy.mockReset();
  main.readOverviewSource.mockResolvedValue({ state: 'error', message: 'not in this test' });
  main.saveOverviewLayout.mockImplementation((id, layout, revision) => Promise.resolve({ ok: true, revision: revision + 1 }));
  main.resetOverviewLayout.mockResolvedValue({ ok: true });
  window.api = partly<WindowApi>({
    ...main,
    platform: 'darwin',
    onOverviewLayoutChanged: listen(listeners.layout),
    onOverviewSourceChanged: listen(listeners.sources),
    onOverviewCloseAsked: listen(listeners.close),
  });
}

/** After each test. */
export function tearDown(): void {
  cleanup();
  for (const open of unsavedEdits()) closeEdit(open);
  for (const heard of Object.values(listeners)) heard.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(Element.prototype, 'scrollTo');
}

let count = 0;

/** A project no test had before: what the window keeps of each is its own. */
export function newProject(name = 'Shop'): PProject {
  count += 1;
  return partly<PProject>({ id: `p${count}`, name, root: '/work/shop', sessions: [] });
}

/** The common Overview with these widgets; with `own`, one the project has for itself over it. */
export function layoutOf(items: readonly Placed[], { own, ...changed }: { own?: readonly Placed[] } & Partial<Omit<OverviewLayoutDto, 'own'>> = {}): OverviewLayoutDto {
  const common = { layout: { version: 1 as const, items: [...items] }, revision: 7 };
  const shown = own ? { layout: { version: 1 as const, items: [...own] }, revision: 3, own: true } : { layout: common.layout, revision: 0, own: false };
  return { ...shown, common, ...changed };
}

const inPage = (project: PProject): ReactElement => (
  <div data-testid="page">
    <OverviewGrid project={project} />
    <button type="button">Another view</button>
  </div>
);

/** The page of the project, with this Overview or with what the main process answers by now. */
export async function show(project: PProject, answer?: OverviewLayoutDto): Promise<Omit<RenderResult, 'rerender'> & { again: (project: PProject) => void }> {
  if (answer) main.getOverviewLayout.mockResolvedValue(answer);
  const { rerender, ...rest } = render(inPage(project));
  await pass();
  return {
    ...rest,
    again: (next) => {
      rerender(inPage(next));
    },
  };
}

export const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });

/** Presses a button, and waits for what comes of it. */
export async function press(name: string | RegExp | HTMLElement): Promise<void> {
  fireEvent.click(name instanceof HTMLElement ? name : button(name));
  await pass();
}

/** The Overview of a new project being composed, once the question which projects it is for is answered. */
export async function compose(answer: OverviewLayoutDto, project: PProject = newProject()): Promise<{ project: PProject; unmount: () => void }> {
  const { unmount } = await show(project, answer);
  await press('Edit overview');
  await press('Continue');
  return { project, unmount };
}

/** A widget in the grid that is composed. */
export const slot = (id: string): HTMLElement => query(document, `[data-slot="${id}"]`);
/** Where each widget is in the grid that is composed, as `x,y wxh`. */
export function places(): Record<string, string> {
  const at = (element: HTMLElement, name: string): string => element.style.getPropertyValue(`--${name}`);
  return Object.fromEntries([...document.querySelectorAll<HTMLElement>('[data-slot]')].map((one) => [one.dataset['slot'] ?? '', `${at(one, 'x')},${at(one, 'y')} ${at(one, 'w')}x${at(one, 'h')}`]));
}

/** What was last said to a screen reader. */
export const said = (): string => query(document, '.ov-w-hidden[aria-live]').textContent;

/** A key, where the focus is. False when the page took it. */
export const key = (name: string, held: KeyboardEventInit = {}): boolean => fireEvent.keyDown(document.activeElement ?? document.body, { key: name, ...held });

type At = Readonly<{ x: number; y: number }>;

/** The pointer pressed on `target`, moved and let go; everything is in the pixels of the window. */
export const pointer = {
  down: (target: Element, { x, y }: At, more: PointerEventInit = {}): void => {
    fireEvent.pointerDown(target, { clientX: x, clientY: y, button: 0, buttons: 1, isPrimary: true, pointerId: 1, ...more });
  },
  to: ({ x, y }: At, buttons = 1): void => {
    fireEvent.pointerMove(window, { clientX: x, clientY: y, buttons, pointerId: 1 });
  },
  up: (): void => {
    fireEvent.pointerUp(window, { pointerId: 1 });
  },
};

/** Presses `target` at `from` and drags it by so many pixels. */
export function drag(target: Element, by: At, from: At = { x: 700, y: 300 }): void {
  pointer.down(target, from);
  pointer.to({ x: from.x + by.x, y: from.y + by.y });
}
