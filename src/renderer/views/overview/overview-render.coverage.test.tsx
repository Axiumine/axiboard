// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Session Overview draws: the groups (folded or not), the header's filter chips and its New session button,
// the empty page's words, how cards are put in place, the size of the cards for each layout and the page's observers.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { demoSessions, geometry, installBrowserParts, makeSession, mocks, observers, resetOverviewModules, resetWorld, withoutHelper } from '../../../../testing/overview-kit';
import { app, openSessions } from '../../app/shell/state';
import * as ov from './overview';
import { setOverviewSearch } from './panel';
import { first, must } from '../../../../testing/must';
import { nth } from '../../../../testing/nth';
import { partly } from '../../../../testing/stand-in';
import { queryOf } from '../../../../testing/test-dom';
import { wireSessions } from '../../app/wire/sessions';
import { wireShell } from '../../app/wire/shell';

wireSessions();
wireShell();

const groupKeys = (): (string | undefined)[] => [...document.querySelectorAll<HTMLElement>('#session-overview .ov-group')].map((group) => group.dataset.groupKey);
const chips = (): string[] => [...document.querySelectorAll('.ov-filter-chip')].map((chip) => chip.firstChild?.textContent ?? '');
const cardIds = (): string[] => [...document.querySelectorAll<HTMLElement>('#session-overview .ov-card')].map((card) => card.dataset.sessionId ?? '');
const cardsEl = (): HTMLElement => must(ov.ovState.cardsEl);
const vars = (): string[] => ['--ov-cols', '--ov-rows', '--ov-card-w', '--ov-card-h'].map((name) => cardsEl().style.getPropertyValue(name));

beforeEach(() => {
  installBrowserParts();
  resetWorld();
  resetOverviewModules();
});
afterEach(() => {
  ov.closeSessionOverview();
  resetOverviewModules();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the groups', () => {
  test('by folder each group has a header with its name and count, and a click folds it away', () => {
    demoSessions(4);
    ov.setOverviewPrefs({ group: { by: 'folder' } });
    ov.openSessionOverview();
    expect(groupKeys()).toEqual(['/demo/alpha', '/demo/beta', '/demo/alpha/.claude/worktrees/spike', '/demo/gamma']);
    const header = first(document, '.ov-group-header');
    expect(header.hidden).toBe(false);
    expect(header.title).toBe('/demo/alpha');
    expect(header.querySelector('.ov-group-count')?.textContent).toBe('1');
    expect(cardsEl().classList.contains('ov-grouped')).toBe(true);
    header.click();
    expect(ov.ensureOverviewPrefs().group.collapsed).toEqual(['/demo/alpha']);
    expect(document.querySelector('.ov-group.collapsed .ov-card')).toBeNull();
    expect(cardIds()).toHaveLength(3);
    document.querySelector<HTMLElement>('.ov-group.collapsed .ov-group-header')?.click();
    expect(ov.ensureOverviewPrefs().group.collapsed).toEqual([]);
    expect(cardIds()).toHaveLength(4);
  });

  test('a worktree is a group of its own, named after its folder', () => {
    demoSessions(3);
    ov.setOverviewPrefs({ group: { by: 'folder' } });
    ov.openSessionOverview();
    const name = document.querySelector('.ov-group[data-group-key="/demo/alpha/.claude/worktrees/spike"] .ov-group-name');
    expect(name?.textContent).toBe('demo/alpha · worktree spike');
  });

  test('groups that left the page take their headers with them, and the others keep their elements', () => {
    demoSessions(3);
    ov.setOverviewPrefs({ group: { by: 'folder' } });
    ov.openSessionOverview();
    const alpha = document.querySelector('.ov-group[data-group-key="/demo/alpha"]');
    openSessions.get('S2-0000')?.element.remove();
    openSessions.delete('S2-0000');
    ov.renderSessionOverview();
    expect(groupKeys()).not.toContain('/demo/beta');
    expect(ov.ovState.groupEls.has('/demo/beta')).toBe(false);
    expect(document.querySelector('.ov-group[data-group-key="/demo/alpha"]')).toBe(alpha);
  });

  test('carousels lay the groups across or down, and fit or scroll their cards', () => {
    demoSessions(4);
    ov.setOverviewPrefs({ group: { by: 'folder', display: 'carousels', axis: 'across', fit: true } });
    ov.openSessionOverview();
    expect(cardsEl().className).toContain('ov-carousels ov-axis-across ov-fit ov-flow-down');
    ov.setOverviewPrefs({ group: { axis: 'down', fit: false } });
    expect(cardsEl().className).toContain('ov-carousels ov-axis-down ov-scroll ov-flow-across');
  });

  test('a group folded on a page shows its header on the page its place falls on', () => {
    demoSessions(4);
    ov.setOverviewPrefs({ group: { by: 'folder', collapsed: ['/demo/beta'] }, layout: { mode: 'grid-fit', cols: 1, rows: 1 } });
    ov.openSessionOverview();
    expect(ov.ovState.pages).toBe(3);
    const folded = ov.ovState.layout?.shown.filter((shown) => shown.collapsed).map((shown) => shown.group.key);
    expect(folded).toEqual([]);
    ov.turnOverviewPage(1);
    expect(ov.ovState.layout?.shown.filter((shown) => shown.collapsed).map((shown) => shown.group.key)).toEqual(['/demo/beta']);
  });
});

describe('the header', () => {
  test('counts the sessions on the page, the docked ones too, and the running ones', () => {
    demoSessions(3, (i) => (i === 0 ? 'stopped' : 'running'));
    ov.openSessionOverview();
    expect(document.querySelector('.ov-count')?.textContent).toBe('3 sessions · 2 running');
    demoSessions(1);
    expect(ov.overviewLastResults()?.total).toBe(3);
  });

  test('says "1 session" for one', () => {
    demoSessions(1);
    ov.openSessionOverview();
    expect(document.querySelector('.ov-count')?.textContent).toBe('1 session · 1 running');
  });

  test('has a chip for each filter that hides sessions, and a click on its × takes the filter off', () => {
    demoSessions(4);
    ov.setOverviewPrefs({ filters: { status: 'running', pinned: 'unpinned', clis: ['claude', 'codex'], period: '30d', place: { kind: 'folder', path: '/demo/alpha' } } });
    ov.openSessionOverview();
    expect(chips()).toEqual(['Running', 'Not pinned', 'Claude Code', 'Codex', 'Last month', 'demo/alpha']);
    for (const label of ['Running', 'Not pinned']) {
      first(document, `.ov-filter-chip-clear[aria-label="Remove the filter ${label}"]`).click();
    }
    expect(ov.ensureOverviewPrefs().filters.status).toBe('all');
    expect(ov.ensureOverviewPrefs().filters.pinned).toBe('all');
    first(document, '.ov-filter-chip-clear[aria-label="Remove the filter Codex"]').click();
    expect(ov.ensureOverviewPrefs().filters.clis).toEqual(['claude']);
    first(document, '.ov-filter-chip-clear[aria-label="Remove the filter Last month"]').click();
    first(document, '.ov-filter-chip-clear[aria-label="Remove the filter demo/alpha"]').click();
    expect(chips()).toEqual(['Claude Code']);
  });

  test('a project place is named after the project, or "Project" when it is gone', () => {
    demoSessions(2);
    ov.setOverviewPrefs({ filters: { place: { kind: 'project', id: 'p1' } } });
    ov.openSessionOverview();
    expect(chips()).toEqual(['Alpha app']);
    ov.setOverviewPrefs({ filters: { place: { kind: 'project', id: 'gone' } } });
    expect(chips()).toEqual(['Project']);
    Reflect.set(app, 'cachedProjectTreeAll', undefined);
    ov.renderSessionOverview();
    expect(chips()).toEqual(['Project']);
  });

  test("a project's page ignores a folder of another project and has no title and no New session", () => {
    demoSessions(4);
    ov.setOverviewPrefs({ filters: { place: { kind: 'folder', path: '/demo/beta' } } });
    ov.openSessionOverview({ projectId: 'p1' });
    expect(ov.overviewAppliedPrefs().filters.place).toBeNull();
    expect(chips()).toEqual([]);
    expect(document.querySelector<HTMLElement>('.ov-new-btn')?.hidden).toBe(true);
    expect(document.querySelector<HTMLElement>('.ov-title')?.hidden).toBe(true);
  });

  test("New session opens the panel's menu from the button", () => {
    demoSessions(2);
    ov.openSessionOverview();
    const button = queryOf(document, '.ov-new-btn', HTMLButtonElement);
    expect(button.hidden).toBe(false);
    button.click();
    expect(mocks.showContextMenu).toHaveBeenCalled();
  });

  test("a button of the page's own is a titled icon whose click stops there", () => {
    const onClick = vi.fn();
    const outer = vi.fn();
    const button = ov.overviewHeaderButton('x-btn', 'Do it', '<svg></svg>', onClick);
    document.body.appendChild(button).parentElement?.addEventListener('click', outer);
    button.click();
    expect(button.className).toBe('x-btn');
    expect([button.title, button.getAttribute('aria-label'), button.type]).toEqual(['Do it', 'Do it', 'button']);
    expect(onClick).toHaveBeenCalledWith(button);
    expect(outer).not.toHaveBeenCalled();
  });
});

describe('an empty page', () => {
  test('says there are no open sessions, or no sessions when closed ones show too', () => {
    ov.openSessionOverview();
    expect(document.querySelector('.ov-empty')?.textContent).toBe('No open sessions.');
    ov.setOverviewPrefs({ includeClosed: true });
    expect(document.querySelector('.ov-empty')?.textContent).toBe('No sessions.');
    expect(document.querySelectorAll('.ov-empty')).toHaveLength(1);
  });

  test('says the filters or the search left nothing', () => {
    demoSessions(2);
    ov.setOverviewPrefs({ filters: { pinned: 'pinned' } });
    ov.openSessionOverview();
    expect(document.querySelector('.ov-empty')?.textContent).toBe('No open session matches the filters.');
    ov.setOverviewPrefs({ includeClosed: true });
    expect(document.querySelector('.ov-empty')?.textContent).toBe('No session matches the filters.');
    setOverviewSearch({ query: 'zzz', ids: new Set() });
    ov.renderSessionOverview();
    expect(document.querySelector('.ov-empty')?.textContent).toBe('No session matches the search.');
  });
});

describe('putting cards in place', () => {
  test('a card moves with moveBefore where the browser has it, so it keeps the keyboard', () => {
    const move = vi.fn(function (this: Element, node: Node, ref: Node | null) {
      this.insertBefore(node, ref);
    });
    vi.stubGlobal('Element', Element);
    Object.defineProperty(Element.prototype, 'moveBefore', { configurable: true, value: move });
    try {
      const parent = document.createElement('div');
      document.body.appendChild(parent);
      const [a, b] = [document.createElement('i'), document.createElement('b')];
      parent.append(a, b);
      ov.placeOverviewNode(parent, b, a);
      expect(move).toHaveBeenCalledWith(b, a);
      expect(parent.firstChild).toBe(b);
      ov.placeOverviewNode(parent, document.createElement('u'), null);
      expect(move).toHaveBeenCalledTimes(1);
      move.mockImplementationOnce(() => {
        throw new Error('other document');
      });
      ov.placeOverviewNode(parent, a, b);
      expect(parent.firstChild).toBe(a);
    } finally {
      delete (Element.prototype as { moveBefore?: unknown }).moveBefore;
    }
  });

  test('without it a card is inserted, and a focus it lost goes back to it', () => {
    demoSessions(3);
    ov.openSessionOverview();
    const input = first(document, '.ov-card[data-session-id="S3-0000"] .xterm-helper-textarea');
    input.focus();
    expect(document.activeElement).toBe(input);
    ov.setOverviewPrefs({ sort: { by: 'name', dir: 'asc' } });
    expect(cardIds()).toEqual(['S3-0000', 'S2-0000', 'S1-0000']);
    expect(document.activeElement).toBe(input);
  });
});

describe('the size of the cards', () => {
  test('a grid that fits shares the page between its rows and columns', () => {
    demoSessions(4);
    ov.setOverviewPrefs({ layout: { mode: 'grid-fit', cols: 2, rows: 2 } });
    ov.openSessionOverview();
    expect(
      vars()
        .map(Number.parseFloat)
        .every((value) => value > 0),
    ).toBe(true);
    ov.setOverviewPrefs({ group: { by: 'folder' }, layout: { mode: 'grid-fit', cols: 2, rows: 2 } });
    expect(vars()[3]).not.toBe('');
    ov.setOverviewPrefs({ group: { by: 'folder', collapsed: ['/demo/beta'] } });
    expect(Number.parseFloat(vars()[3] ?? '0')).toBeGreaterThanOrEqual(ov.OV_MIN_CARD_HEIGHT);
  });

  test('rows, columns and the scrolling grids keep the card size, and carousels do not touch it', () => {
    demoSessions(4);
    ov.openSessionOverview();
    for (const mode of ['rows', 'columns', 'grid-down', 'grid-across'] as const) {
      ov.setOverviewPrefs({ layout: { mode } });
      expect(vars()[0], mode).not.toBe('');
    }
    ov.setOverviewPrefs({ group: { by: 'folder', display: 'carousels' } });
    expect(vars()[2]).not.toBe('');
  });

  test('nothing is sized while the page has no size or no drawing', () => {
    demoSessions(2);
    ov.openSessionOverview();
    cardsEl().style.removeProperty('--ov-card-w');
    geometry.width = 0;
    ov.layoutSessionOverview();
    expect(cardsEl().style.getPropertyValue('--ov-card-w')).toBe('');
    geometry.width = 1000;
    ov.ovState.layout = null;
    ov.layoutSessionOverview();
    expect(cardsEl().style.getPropertyValue('--ov-card-w')).toBe('');
    ov.closeSessionOverview();
    expect(() => ov.layoutSessionOverview()).not.toThrow();
  });
});

describe('the observers of the page', () => {
  const pageObserver = (): { callback: ResizeObserverCallback } => {
    const found = observers.resize.find((observer) => observer.seen.includes(cardsEl()));
    if (!found) throw new Error('No resize observer on the cards area');
    return found;
  };
  const resize = (target: Element, width: number, height: number): void => {
    pageObserver().callback([partly<ResizeObserverEntry>({ target, contentRect: partly<DOMRectReadOnly>({ width, height }) })], partly<ResizeObserver>({}));
  };

  test('a resize of the cards area sizes the cards again', () => {
    demoSessions(2);
    ov.openSessionOverview();
    cardsEl().style.removeProperty('--ov-card-w');
    resize(cardsEl(), 500, 400);
    expect(cardsEl().style.getPropertyValue('--ov-card-w')).not.toBe('');
  });

  test("a resize of a card's terminal fits it, unless it has no size or is not a card's", () => {
    demoSessions(2);
    ov.openSessionOverview();
    mocks.fitAndScroll.mockClear();
    const terminal = must(openSessions.get('S1-0000')?.element);
    resize(terminal, 300, 200);
    expect(mocks.fitAndScroll).toHaveBeenCalledWith(openSessions.get('S1-0000'));
    mocks.fitAndScroll.mockClear();
    resize(terminal, 0, 200);
    resize(terminal, 300, 0);
    resize(document.body, 300, 200);
    expect(mocks.fitAndScroll).not.toHaveBeenCalled();
  });

  test('a terminal that is shown first gets the page it is on, and the keys when the frame comes', () => {
    const frames: (() => void)[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => frames.push(callback));
    demoSessions(3);
    ov.setOverviewPrefs({ layout: { mode: 'grid-fit', cols: 1, rows: 1 } });
    app.activeSessionId = 'S3-0000';
    ov.openSessionOverview();
    expect(ov.ovState.page).toBe(2);
    expect(cardIds()).toEqual(['S3-0000']);
    for (const frame of frames.splice(0)) frame();
    expect(mocks.setActiveSession).toHaveBeenCalledWith('S3-0000');
  });

  test('a frame that comes after the focus moved, or the page closed, does nothing', () => {
    const frames: (() => void)[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => frames.push(callback));
    demoSessions(2);
    app.activeSessionId = 'S1-0000';
    ov.openSessionOverview();
    app.activeSessionId = 'S2-0000';
    for (const frame of frames.splice(0)) frame();
    expect(mocks.setActiveSession).not.toHaveBeenCalled();
    app.activeSessionId = 'S1-0000';
    ov.closeSessionOverview();
    ov.scheduleOverviewRefresh();
    expect(frames).toHaveLength(1);
    frames[0]?.();
    expect(ov.ovState.frame).toBe(0);
  });

  test('the scheduled refresh draws the page again on the next frame', () => {
    const frames: (() => void)[] = [];
    demoSessions(1);
    ov.openSessionOverview();
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => frames.push(callback));
    ov.ovState.frame = 0;
    ov.scheduleOverviewRefresh();
    const time = nth(first(document, '.grid-card-footer').children, 1);
    time.textContent = 'stale';
    frames[0]?.();
    expect(time.textContent).not.toBe('stale');
    expect(ov.ovState.frame).toBe(0);
  });
});

describe('the folders and projects of sessions', () => {
  test("a folder is labelled by its project's root, a worktree after its folder, and no folder says so", () => {
    mocks.helpers.projectRootLabel.mockReturnValue('Alpha root');
    expect(ov.overviewFolderLabel('/demo/alpha')).toBe('Alpha root');
    expect(ov.overviewFolderLabel(null)).toBe('No folder');
    expect(ov.overviewFolderLabel('')).toBe('No folder');
    expect(ov.overviewFolderOf(makeSession(2))).toEqual({ key: '/demo/alpha/.claude/worktrees/spike', label: 'Alpha root · worktree spike' });
    expect(ov.overviewFolderOf(makeSession(0, { projectPath: undefined }))).toEqual({ key: '', label: 'No folder' });
    withoutHelper('projectRootLabel', () => expect(ov.overviewFolderLabel('/demo/alpha')).toBe('demo/alpha'));
  });

  test("a session's project is the helpers' answer, or none", () => {
    expect(ov.overviewProjectOf(makeSession(0))).toEqual({ id: 'p1', name: 'Alpha app' });
    expect(ov.overviewProjectOf(makeSession(3))).toBeNull();
    withoutHelper('projectForSession', () => expect(ov.overviewProjectOf(makeSession(0))).toBeNull());
  });

  test("the sessions are those of the folders' lists and the open terminals, once each, and a project's only its own", () => {
    demoSessions(3);
    Reflect.set(app, 'cachedAllProjects', undefined);
    expect(ov.overviewSessions().map((session) => session.sessionId)).toEqual(['S1-0000', 'S2-0000', 'S3-0000']);
    Reflect.set(app, 'cachedAllProjects', [{ projectPath: '/demo/alpha', sessions: [makeSession(0), makeSession(0), {}] }, { projectPath: '/x' }]);
    expect(ov.overviewSessions().map((session) => session.sessionId)).toEqual(['S1-0000', 'S2-0000', 'S3-0000']);
    ov.setOverviewScope({ projectId: 'p1' });
    expect(ov.overviewSessions().map((session) => session.sessionId)).toEqual(['S1-0000', 'S3-0000']);
  });

  test('the model is given what the page knows of each session', () => {
    demoSessions(4);
    app.activeSessionId = null;
    const ctx = ov.overviewContext({ resort: true, docked: ['S1-0000'] });
    expect([ctx.isOpen('S1-0000'), ctx.isOpen('nope'), ctx.isRunning('S1-0000'), ctx.isRunning('S5-0000')]).toEqual([true, false, true, false]);
    expect([ctx.needsInput('S4-0000'), ctx.isBusy('S2-0000'), ctx.isResponseReady('S6-0000')]).toEqual([true, true, false]);
    expect(ctx.excludeIds?.has('S1-0000')).toBe(true);
    expect(ctx.launchGroupOf(makeSession(0))).toEqual({ key: 'none', label: 'None' });
    expect(ctx.previousOrder).toBeUndefined();
    expect(ov.overviewContext({ resort: false }).excludeIds?.size).toBe(0);
  });
});
