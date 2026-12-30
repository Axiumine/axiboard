// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview's closed cards: the labels, the previews kept per session and asked for in batches, the card
// each closed session draws (and the "+ N older" card), what its buttons and keys do, the cards the page prunes and
// the menus of Resume and "+n earlier".
import { act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { BASE_TIME, demoSessions, installBrowserParts, makeSession, mocks, observers, resetOverviewModules, resetWorld } from '../../../../testing/overview-kit';
import { partly } from '../../../../testing/stand-in';
import { sessionMap } from '../../app/shell/state';
import { formatDate } from '../../ui/utils';
import * as closed from './closed';
import * as ov from './overview';
import { wireSessions } from '../../app/wire/sessions';
import { wireShell } from '../../app/wire/shell';

wireSessions();
wireShell();

const PREFS = { group: { by: 'none' } };
const flush = async (): Promise<void> => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
};

beforeEach(() => {
  installBrowserParts();
  resetWorld();
  resetOverviewModules();
  vi.useFakeTimers();
  window.api = partly<typeof window.api>({ getSessionPreviews: vi.fn(() => Promise.resolve({})) });
});
afterEach(() => {
  closed.unmountOverviewClosedCards();
  ov.closeSessionOverview();
  closed.ovClosed.previews.clear();
  closed.ovClosed.asking.clear();
  closed.ovClosed.resuming.clear();
  closed.overviewExpanded.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, 'api');
});

/** A closed session known to the app, and the model's card for it. */
function closedCard(i: number, more: Record<string, unknown> = {}): { id: string; session: ReturnType<typeof makeSession>; sortTime: number } & Record<string, unknown> {
  const session = makeSession(i, { messageCount: 4 });
  sessionMap().set(session.sessionId, session);
  return { id: session.sessionId, session, sortTime: BASE_TIME - i * 3600_000, ...more };
}
/** What the page's observer says of a card: it came into view, or went out of it. */
const seen = (target: Element, isIntersecting: boolean): IntersectionObserverEntry => partly<IntersectionObserverEntry>({ target, isIntersecting });
const draw = (card: ReturnType<typeof closedCard>): HTMLElement => closed.drawOverviewClosedCard(card, PREFS);

describe('labels', () => {
  test('say how many older, earlier and messages', () => {
    expect(closed.overviewOlderLabel(3)).toBe('+ 3 older');
    expect(closed.overviewEarlierLabel(2)).toBe('+2 earlier');
    expect(closed.overviewMessagesLabel(1)).toBe('1 message');
    expect(closed.overviewMessagesLabel(12)).toBe('12 messages');
  });
});

describe('the previews kept', () => {
  const session = { sessionId: 'a', modified: 'M1' };

  test("a text is kept until the session's `modified` changes", () => {
    const previews: Parameters<typeof closed.keepClosedPreviews>[0] = new Map();
    expect(closed.closedPreviewText(previews, session)).toBeNull();
    expect(closed.closedPreviewWanted(previews, session, 0)).toBe(true);
    closed.keepClosedPreviews(previews, [{ id: 'a', modified: 'M1' }], { a: 'Done.' }, 100);
    expect(closed.closedPreviewText(previews, session)).toBe('Done.');
    expect(closed.closedPreviewWanted(previews, session, 10_000_000)).toBe(false);
    expect(closed.closedPreviewText(previews, { sessionId: 'a', modified: 'M2' })).toBeNull();
    expect(closed.closedPreviewWanted(previews, { sessionId: 'a', modified: 'M2' }, 100)).toBe(true);
  });

  test('no text, or none for this id, is "none yet", asked again a minute later', () => {
    const previews: Parameters<typeof closed.keepClosedPreviews>[0] = new Map();
    closed.keepClosedPreviews(
      previews,
      [
        { id: 'a', modified: 'M1' },
        { id: 'b', modified: 'M1' },
        { id: 'c', modified: 'M1' },
      ],
      { a: '', c: 5 },
      1000,
    );
    expect(closed.closedPreviewText(previews, session)).toBeNull();
    expect(closed.closedPreviewWanted(previews, session, 1000 + closed.OVC_EMPTY_RETRY_MS - 1)).toBe(false);
    expect(closed.closedPreviewWanted(previews, session, 1000 + closed.OVC_EMPTY_RETRY_MS)).toBe(true);
    expect(previews.get('b')?.text).toBe('');
    expect(previews.get('c')?.text).toBe('');
    closed.keepClosedPreviews(previews, [{ id: 'z', modified: undefined }], null, 5);
    expect(previews.get('z')?.text).toBe('');
  });
});

describe('asking for previews', () => {
  test('cards in view together go in one request after a short wait, each asked once', async () => {
    closed.wantClosedPreview({ sessionId: 'a', modified: 'M1' });
    closed.wantClosedPreview({ sessionId: 'b', modified: 'M1' });
    closed.wantClosedPreview({ sessionId: 'a', modified: 'M1' });
    expect(window.api.getSessionPreviews).not.toHaveBeenCalled();
    vi.advanceTimersByTime(closed.OVC_PREVIEW_DELAY_MS);
    await flush();
    expect(window.api.getSessionPreviews).toHaveBeenCalledTimes(1);
    expect(window.api.getSessionPreviews).toHaveBeenCalledWith(['a', 'b']);
    expect(closed.ovClosed.previews.has('a')).toBe(true);
    expect(closed.ovClosed.asking.size).toBe(0);
  });

  test('a session already asked for, or with a preview kept, is not asked again', () => {
    closed.ovClosed.asking.add('a');
    closed.wantClosedPreview({ sessionId: 'a', modified: 'M1' });
    closed.keepClosedPreviews(closed.ovClosed.previews, [{ id: 'b', modified: 'M1' }], { b: 'Text' }, Date.now());
    closed.wantClosedPreview({ sessionId: 'b', modified: 'M1' });
    expect(closed.ovClosed.queue.size).toBe(0);
    expect(closed.ovClosed.timer).toBe(0);
  });

  test('a long list goes in batches, and each answer fills the card drawn for it', async () => {
    const card = closedCard(0);
    const el = draw(card);
    const ids = ['S1-0000', ...Array.from({ length: closed.OVC_PREVIEW_BATCH }, (_, i) => `X${i}`)];
    for (const id of ids) closed.ovClosed.queue.set(id, id === 'S1-0000' ? card.session.modified : undefined);
    const ask = vi.mocked(window.api.getSessionPreviews);
    ask.mockResolvedValueOnce({ 'S1-0000': 'The last message' }).mockResolvedValueOnce({});
    await closed.flushClosedPreviews();
    expect(ask).toHaveBeenCalledTimes(2);
    expect(ask.mock.calls[0]?.[0]).toHaveLength(closed.OVC_PREVIEW_BATCH);
    expect(ask.mock.calls[1]?.[0]).toHaveLength(1);
    expect(el.querySelector('.ov-preview-text')?.textContent).toBe('The last message');
    expect(el.querySelector<HTMLElement>('.ov-preview-text')?.hidden).toBe(false);
  });

  test('a request that fails is logged and counts as "none yet"', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.mocked(window.api.getSessionPreviews).mockRejectedValueOnce(new Error('offline'));
    closed.ovClosed.queue.set('a', 'M1');
    await closed.flushClosedPreviews();
    expect(warn).toHaveBeenCalledWith('[overview] Could not read session previews:', expect.any(Error));
    expect(closed.ovClosed.previews.get('a')?.text).toBe('');
    expect(closed.ovClosed.asking.has('a')).toBe(false);
  });

  test('nothing queued, or no way to ask, asks nothing', async () => {
    await closed.flushClosedPreviews();
    closed.ovClosed.queue.set('a', 'M1');
    Reflect.deleteProperty(window, 'api');
    await closed.flushClosedPreviews();
    expect(closed.ovClosed.queue.size).toBe(0);
    expect(closed.ovClosed.asking.size).toBe(0);
  });

  test('a card with no view yet shows nothing new, and one with no preview kept shows none', () => {
    expect(() => closed.fillClosedPreview(document.createElement('div'), { sessionId: 'a' })).not.toThrow();
    const card = closedCard(0);
    const el = draw(card);
    closed.fillClosedPreview(el, card.session);
    expect(el.querySelector<HTMLElement>('.ov-preview-text')?.hidden).toBe(true);
  });

  test('without a window there is no one to ask', async () => {
    closed.ovClosed.queue.set('a', 'M1');
    vi.stubGlobal('window', undefined);
    await closed.flushClosedPreviews();
    expect(closed.ovClosed.asking.size).toBe(0);
  });
});

describe('a closed card', () => {
  test('shows the name, the folder, the CLI, the count and the time of its session', () => {
    const el = draw(closedCard(0, { earlier: 2, earlierIds: ['S2-0000', 'S3-0000'] }));
    expect(el.className).toBe('grid-card ov-card closed');
    expect(el.dataset.sessionId).toBe('S1-0000');
    expect(el.tabIndex).toBe(-1);
    expect(el.querySelector('.grid-card-name')?.textContent).toBe('Session 1');
    expect(el.querySelector('.ov-chip-folder')?.textContent).toBe('demo/alpha');
    expect(el.querySelector('.ov-chip-cli')?.textContent).toBe('Claude Code');
    expect(el.querySelector('.ov-preview-count')?.textContent).toBe('4 messages');
    expect(el.querySelector('.ov-earlier-btn')?.textContent).toBe('+2 earlier');
    expect(el.querySelector<HTMLElement>('.ov-earlier-btn')?.hidden).toBe(false);
    expect(el.classList.contains('archived')).toBe(false);
  });

  test('drawn again it is the same element, updated: archived, no messages, no earlier ones, the CLI hidden in a CLI group', () => {
    const card = closedCard(2);
    const el = draw(card);
    const again = closed.drawOverviewClosedCard({ ...card, session: { ...card.session, archived: true, messageCount: 0 } }, { group: { by: 'cli' } });
    expect(again).toBe(el);
    expect(el.classList.contains('archived')).toBe(true);
    expect(el.querySelector('.ov-preview-count')?.textContent).toBe('');
    expect(el.querySelector<HTMLElement>('.ov-chip-cli')?.hidden).toBe(true);
    expect(el.querySelector<HTMLElement>('.ov-earlier-btn')?.hidden).toBe(true);
    expect(el.querySelector('.ov-chip-cli')?.textContent).toBe('Codex');
  });

  test('a card that comes into view asks for its preview, and asks again when drawn again in view', () => {
    const card = closedCard(0);
    const el = draw(card);
    const observer = observers.intersection.at(-1);
    expect(observer?.seen).toContain(el);
    closed.onClosedCardsSeen([seen(el, true)]);
    expect(closed.ovClosed.inView.has('S1-0000')).toBe(true);
    expect(closed.ovClosed.queue.has('S1-0000')).toBe(true);
    closed.ovClosed.queue.clear();
    closed.ovClosed.asking.clear();
    draw(card);
    expect(closed.ovClosed.queue.has('S1-0000')).toBe(true);
    closed.onClosedCardsSeen([seen(el, false)]);
    expect(closed.ovClosed.inView.has('S1-0000')).toBe(false);
    closed.onClosedCardsSeen([seen(el, true)]);
    closed.ovClosed.cards.delete('S1-0000');
    closed.onClosedCardsSeen([seen(el, true)]);
  });

  test("a card made where nothing watches the page's cards is still drawn, and a card with no sort time is dated by its session", () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    const card = closedCard(1);
    const el = closed.drawOverviewClosedCard({ id: card.id, session: card.session }, PREFS);
    expect(el.querySelector('.ov-preview-time')?.textContent).toBe(formatDate(new Date(Date.parse(card.session.modified))));
    expect(closed.ovClosed.observer).toBeNull();
  });

  test('its menu is made for the session it stands for even when the app no longer lists it', () => {
    const card = closedCard(0);
    const el = draw(card);
    sessionMap().delete('S1-0000');
    el.querySelector<HTMLElement>('.ov-btn-more')?.click();
    expect(mocks.showContextMenu).toHaveBeenLastCalledWith(expect.arrayContaining([expect.objectContaining({ label: 'Resume' })]), expect.anything());
  });

  test('Resume, ⋯ and "+n earlier" are its buttons; the menus hang from the button', () => {
    demoSessions(1);
    ov.openSessionOverview();
    const card = closedCard(5, { earlier: 1, earlierIds: ['S7-0000'] });
    sessionMap().set('S7-0000', makeSession(6));
    const el = draw(card);
    el.querySelector<HTMLElement>('.ov-btn-more')?.click();
    expect(mocks.showContextMenu).toHaveBeenLastCalledWith(expect.arrayContaining([expect.objectContaining({ label: 'Resume' })]), { anchor: el.querySelector('.ov-btn-more') });
    el.querySelector<HTMLElement>('.ov-earlier-btn')?.click();
    expect(mocks.showContextMenu).toHaveBeenLastCalledWith([expect.objectContaining({ label: 'Session 7' })], { anchor: el.querySelector('.ov-earlier-btn') });
    el.querySelector<HTMLElement>('.ov-resume-btn')?.click();
    expect(closed.ovClosed.resuming.has('S6-0000')).toBe(true);
    expect(el.querySelector<HTMLButtonElement>('.ov-resume-btn')?.disabled).toBe(true);
  });

  test('a click on it stops the live cards looking focused, Enter on the card resumes, a right click opens its menu', () => {
    demoSessions(1);
    ov.openSessionOverview();
    const live = document.querySelector<HTMLElement>('.ov-card:not(.closed)');
    live?.classList.add('focused');
    const el = draw(closedCard(4));
    document.querySelector('#session-overview')?.appendChild(el);
    el.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(live?.classList.contains('focused')).toBe(false);
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    el.querySelector('.ov-resume-btn')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(closed.ovClosed.resuming.size).toBe(0);
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    el.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
    expect(closed.ovClosed.resuming.has('S5-0000')).toBe(true);
    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 3, clientY: 4 });
    el.dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(true);
    expect(mocks.showContextMenu).toHaveBeenLastCalledWith(expect.any(Array), { x: 3, y: 4 });
  });
});

describe('the "+ N older" card', () => {
  test("is one button per group, with its label, and a click shows the group's closed cards", () => {
    const el = closed.drawOverviewClosedCard({ kind: 'older', groupKey: 'g1', count: 4 }, PREFS);
    expect(el.textContent).toBe('+ 4 older');
    expect(el.className).toBe('ov-older-card');
    expect(closed.drawOverviewClosedCard({ kind: 'older', groupKey: 'g1', count: 7 }, PREFS)).toBe(el);
    expect(el.textContent).toBe('+ 7 older');
    el.click();
    expect(closed.overviewExpanded.has('g1')).toBe(true);
  });
});

describe('pruning and closing', () => {
  test('the cards a render did not draw go, and stop being watched; the ones it drew stay', () => {
    const kept = draw(closedCard(0));
    const gone = draw(closedCard(1));
    const older = closed.drawOverviewClosedCard({ kind: 'older', groupKey: 'g1', count: 2 }, PREFS);
    document.body.append(kept, gone, older);
    closed.onClosedCardsSeen([seen(gone, true)]);
    closed.pruneOverviewClosedCards(new Set([kept, older]));
    expect(closed.ovClosed.olderCards.size).toBe(1);
    closed.pruneOverviewClosedCards(new Set([kept]));
    expect(closed.ovClosed.cards.has('S1-0000')).toBe(true);
    expect(closed.ovClosed.cards.has('S2-0000')).toBe(false);
    expect(closed.ovClosed.inView.has('S2-0000')).toBe(false);
    expect(closed.ovClosed.olderCards.size).toBe(0);
    expect(gone.isConnected).toBe(false);
    expect(older.isConnected).toBe(false);
    closed.pruneOverviewClosedCards(new Set([kept]));
    expect(kept.isConnected).toBe(true);
  });

  test('closing the page forgets the cards and the waiting, and keeps the previews', () => {
    draw(closedCard(0));
    closed.drawOverviewClosedCard({ kind: 'older', groupKey: 'g1', count: 2 }, PREFS);
    closed.keepClosedPreviews(closed.ovClosed.previews, [{ id: 'a', modified: 'M' }], { a: 'x' }, 0);
    closed.wantClosedPreview({ sessionId: 'q', modified: 'M' });
    closed.unmountOverviewClosedCards();
    expect([closed.ovClosed.cards.size, closed.ovClosed.olderCards.size, closed.ovClosed.queue.size, closed.ovClosed.timer]).toEqual([0, 0, 0, 0]);
    expect(closed.ovClosed.observer).toBeNull();
    expect(closed.ovClosed.previews.size).toBe(1);
    closed.unmountOverviewClosedCards();
  });
});

describe('keys', () => {
  test('a closed card on the page takes the keyboard focus', () => {
    demoSessions(1);
    ov.openSessionOverview();
    const el = draw(closedCard(3));
    expect(closed.overviewClosedCardOf('S4-0000')).toBeNull();
    expect(closed.focusOverviewClosedCard('S4-0000')).toBe(false);
    ov.ovState.root?.appendChild(el);
    expect(closed.overviewClosedCardOf('S4-0000')).toBe(el);
    expect(closed.overviewClosedCardOf('nope')).toBeNull();
    expect(closed.focusOverviewClosedCard('S4-0000')).toBe(true);
    expect(document.activeElement).toBe(el);
    expect(el.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });
  });
});

describe('Resume', () => {
  test('opens the session in the page: adopted, Resume off while it opens, then on again', async () => {
    demoSessions(1);
    ov.openSessionOverview();
    const el = draw(closedCard(4));
    closed.resumeOverviewSession('S5-0000');
    closed.resumeOverviewSession('S5-0000');
    expect(ov.ovState.adopted.has('S5-0000')).toBe(true);
    expect(el.querySelector<HTMLButtonElement>('.ov-resume-btn')?.disabled).toBe(true);
    await flush();
    expect(mocks.openSession).toHaveBeenCalledTimes(1);
    expect(mocks.openSession).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 'S5-0000' }));
    expect(ov.ovState.adopted.has('S5-0000')).toBe(false);
    expect(closed.ovClosed.resuming.size).toBe(0);
    expect(el.querySelector<HTMLButtonElement>('.ov-resume-btn')?.disabled).toBe(false);
  });

  test('one that fails to open says so and can be resumed again', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    demoSessions(1);
    ov.openSessionOverview();
    draw(closedCard(4));
    mocks.openSession.mockRejectedValueOnce(new Error('gone'));
    closed.resumeOverviewSession('S5-0000');
    await flush();
    expect(warn).toHaveBeenCalledWith('[overview] Could not resume the session S5-0000:', expect.any(Error));
    expect(closed.ovClosed.resuming.size).toBe(0);
  });

  test('a card that is drawn but no longer known to the app still resumes its own session; with no page open, or an unknown id, nothing', () => {
    closed.resumeOverviewSession('S5-0000');
    demoSessions(1);
    ov.openSessionOverview();
    closed.resumeOverviewSession('unknown');
    expect(closed.ovClosed.resuming.size).toBe(0);
    const card = closedCard(4);
    draw(card);
    sessionMap().delete('S5-0000');
    closed.resumeOverviewSession('S5-0000');
    expect(closed.ovClosed.resuming.has('S5-0000')).toBe(true);
  });
});

describe('the menus', () => {
  test("a closed card's menu is Resume, then the session's own items but its splits, and the search's leave-out", () => {
    mocks.sessionMenuItems.mockReturnValue([{ label: 'Split', splitItem: true }, { label: 'Pin session' }]);
    const el = draw(closedCard(2, { earlierIds: ['S9-0000'] }));
    expect(el.isConnected).toBe(false);
    const labels = (session: Parameters<typeof closed.overviewClosedMenuItems>[0]): (string | undefined)[] => closed.overviewClosedMenuItems(session).map((item) => item.label);
    const session = sessionMap().get('S3-0000');
    expect(labels(session)).toEqual(['Resume', undefined, 'Pin session']);
    expect(closed.overviewClosedMenuItems(undefined)).toEqual([]);
    closed.overviewClosedMenuItems(session)[0]?.onClick?.();
    expect(closed.ovClosed.resuming.size).toBe(0);
  });

  test('"+n earlier" lists the other sessions of the conversation, newest first, each to resume', () => {
    demoSessions(1);
    ov.openSessionOverview();
    const earlier = [makeSession(7), makeSession(8)];
    for (const session of earlier) sessionMap().set(session.sessionId, session);
    const items = closed.overviewEarlierMenuItems({ id: 'S7-0000', session: makeSession(6), earlierIds: ['S8-0000', 'gone', 'S9-0000'] });
    expect(items.map((item) => item.label)).toEqual(['Session 8', 'Session 9']);
    expect(typeof items[0]?.hint).toBe('string');
    items[0]?.onClick?.();
    expect(closed.ovClosed.resuming.has('S8-0000')).toBe(true);
    expect(closed.overviewEarlierMenuItems(undefined)).toEqual([]);
  });
});
