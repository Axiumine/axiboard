// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session map as it is used: the cards and the arrows, the tree, the filters, the details, the small map, the keys.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const facts = vi.hoisted((): { now: unknown } => ({ now: null }));
const { stop, exported, alerts } = vi.hoisted(() => ({ stop: vi.fn(() => Promise.resolve()), exported: vi.fn<(...args: unknown[]) => Promise<void>>(), alerts: vi.fn() }));
vi.mock('./map-facts', () => ({ mapFacts: () => facts.now, readMapAnswer: () => scenarios.api.getSessionMap() }));
vi.mock('./map-export', async (actual) => ({ ...(await actual<object>()), exportMap: (...args: unknown[]) => exported(...args) }));
vi.mock('../projects/helpers-island', () => ({ projectHelpers: () => scenarios.helpers }));
vi.mock('../project-page/project-window', () => ({ isMapOwnWindow: () => scenarios.pages.isMapOwnWindow(), projectWindow: () => scenarios.pages.projectWindow(), showProjectHere: (...args: []) => scenarios.pages.showProjectHere(...args) }));
vi.mock('../stopped-session/stopped-session', () => ({ selectSession: (...args: []) => scenarios.pages.selectSession(...args) }));
vi.mock('../agent-profiles/agents-page', () => ({ openAgentPage: (...args: []) => void scenarios.pages.openAgentPage(...args) }));
vi.mock('../session-changes/SessionChangesDialog', () => ({ showSessionChanges: (...args: []) => void scenarios.pages.showSessionChanges(...args) }));
vi.mock('../project-files/files-reveal', () => ({ revealInProjectTree: (...args: []) => scenarios.pages.revealInProjectTree(...args) }));
vi.mock('../project-files/files-menu', () => ({ explorerMenuItems: () => [] }));
vi.mock('../projects/menus-items', () => ({ sessionMenuItems: (one: Parameters<typeof scenarios.menus.sessionMenuItems>[0]) => scenarios.menus.sessionMenuItems(one), projectMenuItems: (one: Parameters<typeof scenarios.menus.projectMenuItems>[0]) => scenarios.menus.projectMenuItems(one) }));
vi.mock('../agent-profiles/agent-page-menu', () => ({ agentMenuItems: (id: string | null) => scenarios.menus.agentMenuItems(id) }));
vi.mock('../../app/shell/running', () => ({ confirmAndStopSession: stop }));
vi.mock('../../ui/overlay-target', async (actual) => ({ ...(await actual<object>()), alertOnTarget: alerts }));

import { must } from '../../../../testing/page-doubles/cov12-dom';
import { NO_FILTERS } from '../../../../shared/src/session-map/filters';
import { app, sessionMap } from '../../app/shell/state';
import { closeContextMenu, openContextMenu } from '../../ui/context-menu';
import { SessionMap } from './SessionMap';
import { mapPlace, openSessionMap, setMapPlace } from './map-place';
import * as scenarios from './session-map.scenarios';

const { API_PROJECT, FACTS, LISTED, SHOP_PROJECT, api, pages, session } = scenarios;
const resized = new Set<() => void>();
const room = { width: 1400, height: 900 };

class ResizeWatch {
  readonly onResize: () => void;
  constructor(onResize: () => void) {
    this.onResize = onResize;
  }
  observe(): void {
    resized.add(this.onResize);
  }
  unobserve(): void {
    this.disconnect();
  }
  disconnect(): void {
    resized.delete(this.onResize);
  }
}

const card = (id: string): HTMLElement => must(document.querySelector<HTMLElement>(`[data-card="${id}"]`));
const isIn = (id: string): boolean => document.querySelector(`[data-card="${id}"]`) !== null;
const sheet = (): string => must(document.querySelector<HTMLElement>('.smap-sheet')).style.transform;
const details = (): HTMLElement => screen.getByRole('complementary', { name: 'Details' });
const button = (name: string): HTMLElement => screen.getByRole('button', { name });
const pick = (label: string): void => must([...must(openContextMenu()).querySelectorAll<HTMLElement>('.ctx-item')].find((one) => one.textContent.includes(label))).click();

async function open(isOwn = false): Promise<void> {
  openSessionMap();
  render(<SessionMap isOwn={isOwn} />);
  await act(async () => {});
}

beforeEach(() => {
  scenarios.startAgain();
  facts.now = FACTS;
  exported.mockReset().mockResolvedValue(undefined);
  alerts.mockClear();
  stop.mockClear();
  Object.assign(room, { width: 1400, height: 900 });
  vi.stubGlobal('ResizeObserver', ResizeWatch);
  vi.stubGlobal('CSS', { escape: (text: string) => text });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => room.width);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => room.height);
  Element.prototype.scrollIntoView = vi.fn();
  sessionMap().clear();
  for (const one of LISTED) sessionMap().set(one.sessionId, one);
  app.cachedProjectTreeAll = { projects: [SHOP_PROJECT, API_PROJECT] };
});
afterEach(() => {
  cleanup();
  closeContextMenu();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  sessionMap().clear();
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
});

describe('the map', () => {
  test('has a card for each session, question and thing, an arrow to each, where each tree comes from and its project', async () => {
    await open();
    expect([...document.querySelectorAll<HTMLElement>('[data-card]')].map((one) => one.dataset.card ?? '').sort((a, b) => a.localeCompare(b))).toEqual(['ask', 'cart', 'deep', 'helper', 'lead', 'lost', 'more', 'notes', 'site', 'wait']);
    expect(document.querySelectorAll('.smap-line-drawn')).toHaveLength(10);
    expect(card('lead').className).toBe('smap-card is-session is-working');
    expect(card('lead').getAttribute('aria-label')).toContain('Title of lead, Fernwood Shop');
    expect(card('lead').textContent).toContain('Checkout');
    expect(card('helper').textContent).toContain('Database expert');
    expect(card('helper').textContent).toContain('Data');
    expect(card('deep').textContent).toContain('Retired');
    expect(card('lost').textContent).toContain('No agent');
    expect(card('ask').getAttribute('aria-label')).toContain('Question to Database, Which columns hold money?');
    expect(card('cart').getAttribute('aria-label')).toContain('cart.ts');
    expect([...document.querySelectorAll('.smap-origin')].map((one) => [one.className, one.textContent])).toEqual([
      ['smap-origin', 'You'],
      ['smap-origin is-lost', 'A session of last year'],
    ]);
    expect(document.querySelector('.smap-heading')?.textContent).toBe('Fernwood ShopFernwood Shop4 sessions');
    expect(document.querySelector('.smap-line-drawn.is-working')).not.toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Session map' }));
  });

  test('a session alone is shown when asked, from its schedule', async () => {
    await open();
    expect(isIn('alone')).toBe(false);
    fireEvent.click(screen.getByRole('checkbox', { name: /Sessions with no links/ }));
    expect(isIn('alone')).toBe(true);
    expect([...document.querySelectorAll('.smap-origin')].at(-1)?.textContent).toBe('Nightly');
  });

  test('says why it is empty, and that something could not be read', async () => {
    facts.now = { sessions: [session('alone', 1)], questions: [], things: [] };
    api.getSessionMap.mockRejectedValue(new Error('gone'));
    await open();
    expect(screen.getByText(/Change the filters, or show the sessions with no links/)).toBeTruthy();
    expect(document.querySelector('.smap-foot')?.textContent).toMatch(/could not be read/i);
    cleanup();
    facts.now = { sessions: [], questions: [], things: [] };
    await open();
    expect(screen.getByText('There are no sessions yet.')).toBeTruthy();
    expect(button('Export')).toHaveProperty('disabled', true);
  });

  test('is fitted as it opens and as the window changes, until somebody moves it, and again when asked', async () => {
    await open();
    const first = sheet();
    Object.assign(room, { width: 3000 });
    act(() => resized.forEach((read) => read()));
    const wide = sheet();
    expect(wide).not.toBe(first);
    fireEvent.click(button('Larger'));
    const larger = sheet();
    Object.assign(room, { width: 1400 });
    act(() => resized.forEach((read) => read()));
    expect(sheet()).toBe(larger);
    fireEvent.click(button('Smaller'));
    fireEvent.click(button('Smaller'));
    expect(sheet()).not.toBe(larger);
    fireEvent.click(screen.getByTitle('Full size'));
    expect(screen.getByTitle('Full size').textContent).toBe('100%');
    fireEvent.click(button('Fit'));
    expect(sheet()).toBe(first);
  });

  test('waits for its window to have a size', async () => {
    room.width = 0;
    setMapPlace({ chosen: 'lead' });
    await open();
    expect(sheet()).toBe('translate(24px, 24px) scale(1)');
    room.width = 3000;
    act(() => resized.forEach((read) => read()));
    expect(sheet()).not.toBe('translate(24px, 24px) scale(1)');
  });

  test('the wheel moves it, and enlarges it with Ctrl', async () => {
    await open();
    const canvas = must(document.querySelector('.smap-canvas'));
    const before = sheet();
    fireEvent.wheel(canvas, { deltaX: 10, deltaY: 30 });
    const moved = sheet();
    expect(moved).not.toBe(before);
    fireEvent.wheel(canvas, { deltaY: -100, ctrlKey: true, clientX: 50, clientY: 40 });
    expect(sheet()).toMatch(/scale\(1\.\d+\)/);
  });

  test('a drag moves it, and the click that ends it chooses nothing; a click that moved a little is one', async () => {
    await open();
    const canvas = must(document.querySelector('.smap-canvas'));
    const before = sheet();
    const move = (x: number, buttons = 1): void => void act(() => window.dispatchEvent(new MouseEvent('pointermove', { clientX: x, clientY: 100, buttons })));
    const drag = (button: number, x: number): void => {
      fireEvent.pointerDown(canvas, { button, clientX: 100, clientY: 100 });
      move(x);
    };
    drag(2, 200);
    drag(0, 102);
    expect(sheet()).toBe(before);
    fireEvent.click(card('lead'));
    expect(mapPlace.get().chosen).toBe('lead');
    setMapPlace({ chosen: null });
    act(() => {
      window.dispatchEvent(new Event('pointerup'));
    });
    drag(0, 180);
    const moved = sheet();
    expect(moved).not.toBe(before);
    move(260, 0);
    move(300);
    expect(sheet()).toBe(moved);
    fireEvent.click(card('lead'));
    expect(mapPlace.get().chosen).toBeNull();
  });
});

describe('a card', () => {
  test('chosen has its chain lit, and its details; a click beside the cards lets it go', async () => {
    await open();
    fireEvent.click(card('helper'));
    const classes = (id: string): string => card(id).className;
    expect(classes('helper')).toContain('is-chosen');
    expect(['lead', 'deep', 'wait'].map((id) => classes(id).includes('is-faint'))).toEqual([false, false, false]);
    expect(['ask', 'lost', 'cart'].map((id) => classes(id).includes('is-faint'))).toEqual([true, true, true]);
    expect(document.querySelectorAll('.smap-line-drawn.is-lit')).toHaveLength(4);
    expect(within(details()).getByRole('heading').textContent).toBe('Title of helper');
    fireEvent.click(must(document.querySelector('.smap-canvas')));
    expect(screen.queryByRole('complementary')).toBeNull();
  });

  test('that is in the map no more has no details, and lights nothing', async () => {
    setMapPlace({ chosen: 'gone' });
    await open();
    expect(screen.queryByRole('complementary')).toBeNull();
    expect(document.querySelector('.smap-card.is-faint')).toBeNull();
  });

  test('that the filters hide keeps its details', async () => {
    setMapPlace({ chosen: 'lost', filters: { ...NO_FILTERS, query: 'helper', hides: ['query'] } });
    await open();
    expect(isIn('lost')).toBe(false);
    expect(within(details()).getByRole('heading').textContent).toBe('Title of lost');
  });

  test('is chosen with the keys too, and two clicks open it beside the map', async () => {
    await open();
    fireEvent.keyDown(card('ask'), { key: 'a' });
    fireEvent.keyDown(must(document.querySelector('.smap-canvas')), { key: 'Enter' });
    expect(mapPlace.get().chosen).toBeNull();
    fireEvent.keyDown(card('ask'), { key: ' ' });
    expect(mapPlace.get().chosen).toBe('ask');
    fireEvent.keyDown(card('lead'), { key: 'Enter' });
    expect(mapPlace.get().chosen).toBe('lead');
    // The map may have moved under the pointer: the second click is of the same card.
    fireEvent.click(card('cart'), { detail: 2 });
    expect(mapPlace.get()).toMatchObject({ isBeside: true, chosen: 'lead' });
    expect(pages.selectSession).toHaveBeenCalledTimes(1);
    fireEvent.click(card('helper'));
    expect(pages.selectSession).toHaveBeenCalledTimes(2);
  });

  test('has its menu under the right button, and the map none where there is nothing', async () => {
    await open();
    fireEvent.contextMenu(must(card('lead').querySelector('.smap-title')));
    expect(openContextMenu()?.textContent).toContain('menu of session lead');
    closeContextMenu();
    fireEvent.contextMenu(must(document.querySelector('.smap-canvas')));
    expect(openContextMenu()).toBeNull();
  });
});

describe('the details', () => {
  const rows = (): Record<string, string> => Object.fromEntries([...details().querySelectorAll('dl > div')].map((row) => [row.querySelector('dt')?.textContent ?? '', row.querySelector('dd')?.textContent ?? '']));

  test('of a session say all that is known of it, and lead to the ones it is linked with', async () => {
    await open();
    fireEvent.click(card('lead'));
    expect(rows()).toMatchObject({ State: 'WorkingStop', Project: 'Fernwood ShopFernwood Shop', Track: 'Checkout', Agent: 'No agent', 'Started by': 'you', Started: 'Title of helper', Asked: '1 question', Made: '4 things', Messages: '40', 'Pull request': '#12' });
    expect(rows().Context).toMatch(/tokens$/);
    expect(rows()['Runs on']).toContain('Claude · claude-opus-5-6');
    fireEvent.click(button('Stop'));
    expect(stop).toHaveBeenCalledWith('lead');
    fireEvent.click(within(details()).getByRole('button', { name: 'Title of helper' }));
    expect(rows()).toMatchObject({ Agent: 'Database expertKnows the schema', Squad: 'Data', 'Started by': 'Title of lead' });
    fireEvent.click(card('deep'));
    expect(rows()).toMatchObject({ State: 'Closed', Continues: 'Title of helper', 'Runs on': ' Terminal' });
    expect(rows()).not.toHaveProperty('Last activity');
    fireEvent.click(card('lost'));
    expect(rows()['Asked from']).toContain('A session of last year');
  });

  test('of a question say who asked whom, and that its answer is not kept', async () => {
    await open();
    fireEvent.click(card('ask'));
    expect(within(details()).getByRole('heading').textContent).toBe('“Which columns hold money?”');
    expect(rows()).toMatchObject({ 'Asked by': 'Title of lead', 'Answered by': 'Database expertKnows the schema', On: 'Codex' });
    expect(details().textContent).toContain('never its answer');
    fireEvent.click(within(details()).getByRole('button', { name: 'Title of lead' }));
    expect(mapPlace.get().chosen).toBe('lead');
  });

  test('of a thing say where it is and who made it', async () => {
    await open();
    fireEvent.click(card('site'));
    expect(rows()).toMatchObject({ Address: 'http://localhost:4780', 'Served by': 'node', 'Made by': 'Title of lead' });
    fireEvent.click(card('notes'));
    expect(rows()).toMatchObject({ Path: '/elsewhere/notes.md', Changed: '2 changes' });
    expect(rows()).not.toHaveProperty('When');
    fireEvent.click(within(details()).getByRole('button', { name: 'Title of lead' }));
    expect(mapPlace.get().chosen).toBe('lead');
  });

  test('have the three ways to open, the menu and a button that closes them', async () => {
    await open();
    fireEvent.click(card('lead'));
    fireEvent.click(button('New window'));
    expect(api.openProjectWindow).toHaveBeenCalledWith('shop', 'sessions', { session: 'lead' });
    fireEvent.click(button('Beside the map'));
    expect(button('Beside the map').className).toBe('is-on');
    fireEvent.click(button('Its menu'));
    expect(openContextMenu()?.textContent).toContain('menu of session lead');
    closeContextMenu();
    fireEvent.click(button('Close the details'));
    expect(screen.queryByRole('complementary')).toBeNull();
  });
});

describe('the filters', () => {
  const choose = (filter: string, name: string): void => {
    fireEvent.click(screen.getByRole('button', { name: (name) => name.startsWith(filter) }));
    fireEvent.click(screen.getByRole('checkbox', { name }));
  };

  test('dim the others, or hide them, and say how many', async () => {
    await open();
    choose('Project', 'Tidewater API');
    expect(card('lost').className).toContain('is-dimmed');
    expect(card('helper').className).not.toContain('is-dimmed');
    expect(button('Project Tidewater API')).toBeTruthy();
    expect(document.querySelector('.smap-foot')?.textContent).toContain(' dimmed');
    fireEvent.click(screen.getByRole('checkbox', { name: /Hide the others/ }));
    expect(isIn('lost')).toBe(false);
    expect(card('lead').className).toContain('is-veiled');
    expect(card('lead').getAttribute('aria-label')).toBe('Hidden by the filters');
    expect(document.querySelector('.smap-foot')?.textContent).toContain(' hidden');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Fernwood Shop' }));
    expect(button('Project 2')).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Fernwood Shop' }));
    fireEvent.click(button('Project Tidewater API'));
    expect(document.querySelector('.smap-popover')).toBeNull();
    fireEvent.click(button('Clear'));
    expect(isIn('lost')).toBe(true);
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
  });

  test('a CLI has its name; Escape closes the choices and not the map', async () => {
    await open();
    choose('CLI', 'Codex');
    expect(button('CLI Codex')).toBeTruthy();
    // The choices hear the keys from the moment after they opened.
    await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect([document.querySelector('.smap-popover'), mapPlace.get().isOpen]).toEqual([null, true]);
  });

  test('the search lights what has the text, as its buttons say', async () => {
    await open();
    const field = screen.getByRole('textbox', { name: 'Find in the map' });
    fireEvent.change(field, { target: { value: 'CART' } });
    expect([card('cart').className.includes('is-dimmed'), card('site').className.includes('is-dimmed')]).toEqual([false, true]);
    fireEvent.click(button('Match case'));
    expect(card('cart').className).toContain('is-dimmed');
    fireEvent.click(button('Hide the others'));
    expect(button('Hide the others').textContent).toBe('Hide');
    expect(isIn('site')).toBe(false);
    setMapPlace({ filters: NO_FILTERS });
    await act(async () => {});
    fireEvent.click(button('Use regular expression'));
    fireEvent.change(field, { target: { value: '(' } });
    expect(field.getAttribute('aria-invalid')).toBe('true');
  });
});

describe('the tree', () => {
  test('has the same cards one under the other, under their project, and brings the chosen one in sight', async () => {
    await open();
    fireEvent.click(button('Tree'));
    expect(document.querySelector('.smap-canvas')).toBeNull();
    expect(screen.getAllByRole('heading', { level: 3 }).map((one) => one.textContent)).toEqual(['Fernwood ShopFernwood Shop']);
    expect(screen.getByText('Started by you')).toBeTruthy();
    expect(must(card('lead').parentElement).querySelectorAll('[data-card]')).toHaveLength(9);
    fireEvent.click(card('deep'));
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
    expect(card('deep').className).toContain('is-chosen');
    fireEvent.click(screen.getByRole('checkbox', { name: /Sessions with no links/ }));
    expect(screen.getAllByRole('heading', { level: 3 }).map((one) => one.textContent)).toContain('No project');
    fireEvent.click(button('Map'));
    expect(document.querySelector('.smap-canvas')).not.toBeNull();
  });
});

describe('the small map', () => {
  const mini = (): SVGSVGElement => must(document.querySelector<SVGSVGElement>('.smap-mini svg'));

  test('has a mark for each card, the dimmed ones faint, and where the map is', async () => {
    setMapPlace({ filters: { ...NO_FILTERS, query: 'cart' } });
    await open();
    expect(mini().querySelectorAll('.smap-mark')).toHaveLength(10);
    expect(mini().querySelectorAll('.smap-mark.is-faint')).toHaveLength(9);
    expect(mini().querySelector('.smap-sight')).not.toBeNull();
  });

  test('a click and a drag in it move the map there, and choose nothing', async () => {
    await open();
    fireEvent.click(button('Larger'));
    const before = sheet();
    fireEvent.pointerDown(mini(), { button: 2, clientX: 150, clientY: 120 });
    expect(sheet()).toBe(before);
    fireEvent.pointerDown(mini(), { button: 0, clientX: 150, clientY: 120 });
    const there = sheet();
    expect(there).not.toBe(before);
    act(() => {
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: 10, clientY: 10, buttons: 1 }));
    });
    expect(sheet()).not.toBe(there);
    fireEvent.click(card('lead'));
    fireEvent.click(mini());
    expect(mapPlace.get().chosen).toBe('lead');
  });
});

describe('the head', () => {
  test('exports what is in sight, and says why when it cannot', async () => {
    await open();
    fireEvent.click(button('Export'));
    pick('SVG');
    expect(exported.mock.calls[0]?.[0]).toBe('svg');
    for (const [thrown, said] of [
      [new Error('Too large'), 'Too large'],
      ['no room', 'no room'],
    ]) {
      exported.mockRejectedValueOnce(thrown);
      fireEvent.click(button('Export'));
      pick('PNG');
      await act(async () => {});
      expect(alerts).toHaveBeenLastCalledWith(said);
    }
  });

  test('closes the map, or opens it in a window of its own, which has a pin in their place', async () => {
    await open();
    fireEvent.click(button('Open in a window of its own'));
    expect(api.openProjectWindow).toHaveBeenCalledWith('*', 'map');
    expect(mapPlace.get().isOpen).toBe(false);
    openSessionMap();
    fireEvent.click(button('Close the map'));
    expect(mapPlace.get().isOpen).toBe(false);
    cleanup();
    await open(true);
    expect(screen.queryByRole('button', { name: 'Close the map' })).toBeNull();
    expect(document.getElementById('tool-window-pin')).not.toBeNull();
  });
});

describe('Escape', () => {
  const press = (on: Element = document.body, key = 'Escape'): boolean => fireEvent.keyDown(on, { key });

  test('closes what is beside the map, then the details, then the map', async () => {
    await open();
    setMapPlace({ isBeside: true, chosen: 'lead' });
    await act(async () => {});
    expect(press(document.body, 'a')).toBe(true);
    expect(press()).toBe(false);
    expect(mapPlace.get()).toMatchObject({ isBeside: false, chosen: 'lead' });
    press(card('lead'));
    expect(mapPlace.get()).toMatchObject({ isOpen: true, chosen: null });
    press();
    expect(mapPlace.get().isOpen).toBe(false);
  });

  test('a window of its own stays, and the button over the page beside closes that page', async () => {
    await open(true);
    expect(press()).toBe(true);
    expect(mapPlace.get().isOpen).toBe(true);
    setMapPlace({ isBeside: true });
    await act(async () => {});
    fireEvent.click(button('Map only'));
    expect(mapPlace.get().isBeside).toBe(false);
  });

  test('is of the page beside, of a menu or of a dialog when it is pressed there', async () => {
    await open();
    const page = document.createElement('textarea');
    document.body.append(page);
    press(page);
    expect(mapPlace.get().isOpen).toBe(true);
    page.className = 'some-overlay';
    press();
    expect(mapPlace.get().isOpen).toBe(true);
    page.remove();
    fireEvent.contextMenu(card('lead'));
    press(card('lead'));
    expect(mapPlace.get().isOpen).toBe(true);
  });
});
