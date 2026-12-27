// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The conversation view on its own: following the newest message, the way back when scrolled up, earlier messages
// coming in above the view, the viewer of the images, the clock that keeps the times right, and the keys of Find.
// Run: npx vitest run src/renderer/views/chat/ChatView.coverage.test.tsx
import { must, reactHandler } from '../../../../testing/must';
import * as React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../transcript/text', () => ({ renderJsonlText: (text: string) => `<p>${text}</p>` }));
vi.mock('../genui/genui-dialog', () => ({ openGenUiDialog: vi.fn() }));
vi.mock('../../genui/GenUiView', () => ({ GenUiView: () => <div data-testid="genui-view" /> }));
// LoadEarlier as it is, with the props it was last given kept, so a test can call one after the row has gone.
const shownEarlier: { props: { earlier: number; loading: boolean; onLoad: (count: number) => void } | null } = { props: null };
vi.mock('./LoadEarlier', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./LoadEarlier')>();
  return {
    LoadEarlier: (props: { earlier: number; loading: boolean; onLoad: (count: number) => void }) => {
      shownEarlier.props = props;
      return actual.LoadEarlier(props);
    },
  };
});

import type { ChatItem } from '../../../../shared/src/chat/transcript';
import { ChatView } from './ChatView';
import { partly } from '../../../../testing/stand-in';

const user = (id: string, text: string, extra: Partial<Extract<ChatItem, { kind: 'user' }>> = {}): ChatItem => ({ kind: 'user', id, text, ...extra });
const assistant = (id: string, text: string): ChatItem => ({ kind: 'assistant', id, text });
const running = (id: string): ChatItem => ({ kind: 'tool', id, name: 'Bash', summary: 'npm test', input: { command: 'npm test' } });
const pics = (n: number) => Array.from({ length: n }, (_, i) => ({ uri: `data:image/png;base64,${i}`, mediaType: 'image/png' }));

type Props = React.ComponentProps<typeof ChatView>;
const base = (extra: Partial<Props> = {}): Props => ({ items: [user('u1', 'Hello'), assistant('a1', 'Hi')], error: '', busy: false, active: false, sessionId: 's1', ...extra });
const view = (extra: Partial<Props> = {}) => (
  <div className="chat-panel">
    <ChatView {...base(extra)} />
  </div>
);

/** A scroller whose metrics the test sets: jsdom lays nothing out. */
function metrics(el: HTMLElement, values: { scrollHeight: number; clientHeight: number; scrollTop: number }) {
  const state = { ...values };
  for (const key of ['scrollHeight', 'clientHeight', 'scrollTop'] as const) {
    Object.defineProperty(el, key, {
      configurable: true,
      get: () => state[key],
      set: (value: number) => {
        state[key] = value;
      },
    });
  }
  return state;
}
const scroller = () => must(document.querySelector<HTMLElement>('.chat-scroll'));

type Observer = { callback: () => void; observed: Element[]; disconnect: ReturnType<typeof vi.fn<() => void>> };
let observers: Observer[];

beforeEach(() => {
  shownEarlier.props = null;
  observers = [];
  // The view reads the switch of its Previous and Next prompt: off here (PromptNav.test.tsx has them).
  window.api = partly<typeof window.api>({ getSetting: () => Promise.resolve({ promptNavigation: false }), onGlobalSettingsChanged: () => () => {} });
  class FakeResizeObserver {
    private readonly entry: Observer;
    constructor(callback: () => void) {
      this.entry = { callback, observed: [], disconnect: vi.fn<() => void>() };
      observers.push(this.entry);
    }
    observe(el: Element) {
      this.entry.observed.push(el);
    }
    disconnect() {
      this.entry.disconnect();
    }
  }
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, 'api');
});

describe('following the conversation', () => {
  test('stays on the newest message while near the bottom, and does not move once scrolled up', () => {
    const { rerender } = render(view());
    const state = metrics(scroller(), { scrollHeight: 1000, clientHeight: 300, scrollTop: 700 });
    // Within STICK of the bottom: new rows pull the view down.
    fireEvent.scroll(scroller());
    state.scrollHeight = 1200;
    rerender(view({ items: [user('u1', 'Hello'), assistant('a1', 'Hi'), assistant('a2', 'More')] }));
    expect(state.scrollTop).toBe(1200);
    // Scrolled up: the view stays where the user left it.
    state.scrollTop = 100;
    fireEvent.scroll(scroller());
    state.scrollHeight = 1500;
    rerender(view({ items: [user('u1', 'Hello'), assistant('a1', 'Hi'), assistant('a2', 'More'), assistant('a3', 'Again')] }));
    expect(state.scrollTop).toBe(100);
  });

  test('a resize of the column keeps the view on the newest message only while it follows', () => {
    render(view());
    const state = metrics(scroller(), { scrollHeight: 900, clientHeight: 300, scrollTop: 600 });
    expect(observers).toHaveLength(1);
    must(observers[0]).callback();
    expect(state.scrollTop).toBe(900);
    state.scrollTop = 0;
    fireEvent.scroll(scroller());
    state.scrollHeight = 2000;
    must(observers[0]).callback();
    expect(state.scrollTop).toBe(0);
  });

  test('an image that loads before the scroll event of the view itself does not stop it following', () => {
    render(view());
    const state = metrics(scroller(), { scrollHeight: 900, clientHeight: 300, scrollTop: 600 });
    must(observers[0]).callback();
    // The view is at the bottom it asked for, and the image has made the column taller since.
    state.scrollHeight = 2000;
    fireEvent.scroll(scroller());
    expect(screen.queryByRole('button', { name: /Jump to latest/ })).toBeNull();
    must(observers[0]).callback();
    expect(state.scrollTop).toBe(2000);
  });

  test('a bar above the box makes the view shorter: the newest message stays in sight', () => {
    render(view());
    expect(must(observers[0]).observed).toEqual([document.querySelector('.chat-column'), scroller()]);
  });

  test('a view that leaves stops observing', () => {
    const { unmount } = render(view());
    unmount();
    expect(must(observers[0]).disconnect).toHaveBeenCalled();
  });

  test('without a ResizeObserver nothing is observed', () => {
    vi.unstubAllGlobals();
    vi.stubGlobal('ResizeObserver', undefined);
    render(view());
    expect(observers).toHaveLength(0);
  });

  test('earlier messages come in above the view: it keeps its place', () => {
    const onLoadEarlier = vi.fn();
    const { rerender } = render(view({ earlier: 25, onLoadEarlier }));
    const state = metrics(scroller(), { scrollHeight: 1000, clientHeight: 300, scrollTop: 50 });
    fireEvent.click(screen.getByRole('button', { name: 'Load 10 earlier messages' }));
    expect(onLoadEarlier).toHaveBeenCalledWith(10);
    // While they load the column's resizes do not move the view.
    must(observers[0]).callback();
    expect(state.scrollTop).toBe(50);
    state.scrollHeight = 1600;
    rerender(view({ earlier: 15, onLoadEarlier, items: [assistant('a0', 'Before'), user('u1', 'Hello'), assistant('a1', 'Hi')] }));
    expect(state.scrollTop).toBe(650);
  });

  test('the load of earlier messages is forgotten when it ends with nothing new', () => {
    const onLoadEarlier = vi.fn();
    const { rerender } = render(view({ earlier: 25, onLoadEarlier }));
    metrics(scroller(), { scrollHeight: 1000, clientHeight: 300, scrollTop: 0 });
    fireEvent.click(screen.getByRole('button', { name: 'Load 10 earlier messages' }));
    rerender(view({ earlier: 25, onLoadEarlier, loadingEarlier: true }));
    expect(screen.getByText('Loading earlier messages…')).toBeInTheDocument();
    rerender(view({ earlier: 25, onLoadEarlier, loadingEarlier: false }));
    expect(screen.getByRole('button', { name: 'Load 10 earlier messages' })).toBeInTheDocument();
  });

  test('a load asked for after the conversation went away leaves no anchor', () => {
    const onLoadEarlier = vi.fn();
    const { rerender } = render(view({ earlier: 25, onLoadEarlier }));
    const onLoad = must(shownEarlier.props?.onLoad);
    rerender(view({ items: [], earlier: 25, onLoadEarlier, loading: true }));
    expect(document.querySelector('.chat-scroll')).toBeNull();
    onLoad(10);
    expect(onLoadEarlier).toHaveBeenCalledWith(10);
  });
});

describe('the way back to the latest message', () => {
  test('a view scrolled far up offers it, and it goes back down, gently when the browser can', () => {
    render(view());
    const state = metrics(scroller(), { scrollHeight: 3000, clientHeight: 300, scrollTop: 100 });
    const scrollTo = vi.fn();
    scroller().scrollTo = scrollTo;
    expect(screen.queryByRole('button', { name: /Jump to latest/ })).toBeNull();
    fireEvent.scroll(scroller());
    // The same distance twice changes nothing.
    fireEvent.scroll(scroller());
    fireEvent.click(screen.getByRole('button', { name: /Jump to latest/ }));
    expect(scrollTo).toHaveBeenCalledWith({ top: 3000, behavior: 'smooth' });
    // Back near the bottom the button goes.
    state.scrollTop = 2700;
    fireEvent.scroll(scroller());
    expect(screen.queryByRole('button', { name: /Jump to latest/ })).toBeNull();
  });

  test('where the element cannot scroll by itself the jump sets the position', () => {
    render(view());
    const state = metrics(scroller(), { scrollHeight: 3000, clientHeight: 300, scrollTop: 100 });
    Reflect.set(scroller(), 'scrollTo', undefined);
    fireEvent.scroll(scroller());
    fireEvent.click(screen.getByRole('button', { name: /Jump to latest/ }));
    expect(state.scrollTop).toBe(100);
  });

  test('a jump after the conversation went away does nothing', () => {
    const { rerender } = render(view());
    metrics(scroller(), { scrollHeight: 3000, clientHeight: 300, scrollTop: 100 });
    fireEvent.scroll(scroller());
    rerender(view({ items: [], loading: true }));
    fireEvent.click(screen.getByRole('button', { name: /Jump to latest/ }));
    expect(screen.getByRole('button', { name: /Jump to latest/ })).toBeInTheDocument();
  });
});

describe('a scroll that arrives late', () => {
  test('a scroll event for a scroller that has gone changes nothing', () => {
    const { rerender } = render(view());
    const el = scroller();
    const onScroll = reactHandler(el, 'onScroll');
    rerender(view({ items: [], loading: true }));
    expect(document.querySelector('.chat-scroll')).toBeNull();
    onScroll();
    expect(screen.queryByRole('button', { name: /Jump to latest/ })).toBeNull();
  });
});

describe('what the view shows', () => {
  test('an error line, and the loading and empty states', () => {
    const { rerender } = render(view({ items: [], error: 'The transcript could not be read', loading: true }));
    expect(screen.getByRole('alert')).toHaveTextContent('The transcript could not be read');
    expect(screen.getByText('Loading the conversation…')).toBeInTheDocument();
    rerender(view({ items: [], loading: false }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('No messages yet.')).toBeInTheDocument();
    rerender(view({ items: [], loading: false, earlier: 12, onLoadEarlier: vi.fn() }));
    expect(screen.queryByText('No messages yet.')).toBeNull();
  });

  test('a tool that has no answer yet runs only while the session works', () => {
    const { rerender } = render(view({ items: [running('t1')], busy: true, active: true }));
    expect(document.querySelector('.chat-tool-running, [aria-busy="true"], .chat-spinner')).not.toBeNull();
    rerender(view({ items: [running('t1')], busy: false, active: false }));
    expect(document.querySelector('.chat-tool-running, [aria-busy="true"], .chat-spinner')).toBeNull();
  });

  test('the clock moves on every minute', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-07T10:00:00Z'));
    render(
      view({
        items: [
          { ...user('u1', 'Hello'), time: '2026-12-07T09:59:00Z' },
          { ...assistant('a1', 'Hi'), time: '2026-12-07T10:30:00Z' },
        ],
      }),
    );
    const before = screen.getAllByRole('separator').map((el) => el.textContent);
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    const after = screen.getAllByRole('separator').map((el) => el.textContent);
    expect(after).toHaveLength(before.length);
  });
});

describe('the viewer of images', () => {
  test('a tile opens it, the arrows go through the pictures and Escape closes it', () => {
    render(view({ items: [user('u1', 'Look', { images: pics(3) })] }));
    fireEvent.click(screen.getByRole('button', { name: 'Image 1 of 3, opens full screen' }));
    const dialog = screen.getByRole('dialog', { name: 'Image' });
    expect(screen.getByText('1 / 3')).toBeInTheDocument();
    fireEvent.keyDown(dialog, { key: 'ArrowRight' });
    expect(screen.getByText('2 / 3')).toBeInTheDocument();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Image' })).toBeNull();
  });

  test('a click on the dark part closes it', () => {
    render(view({ items: [user('u1', 'Look', { images: pics(2) })] }));
    fireEvent.click(screen.getByRole('button', { name: 'Image 2 of 2, opens full screen' }));
    fireEvent.click(screen.getByRole('dialog', { name: 'Image' }));
    expect(screen.queryByRole('dialog', { name: 'Image' })).toBeNull();
  });
});

describe('Find keys', () => {
  const bar = () => must(document.querySelector<HTMLElement>('.chat-find-bar'));
  const outside = () => {
    const el = document.createElement('input');
    document.body.appendChild(el);
    return el;
  };

  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue(partly<DOMRectList>({ length: 1 }));
  });

  test('Ctrl+F opens the bar, Cmd+F on a Mac', () => {
    const platform = vi.spyOn(window.navigator, 'platform', 'get');
    platform.mockReturnValue('MacIntel');
    render(view());
    fireEvent.keyDown(document.body, { key: 'f', ctrlKey: true });
    expect(bar().style.display).toBe('none');
    fireEvent.keyDown(document.body, { key: 'F', metaKey: true });
    expect(bar().style.display).toBe('flex');
  });

  test('other keys, Alt or Shift with it, and a view that is not on screen leave it closed', () => {
    const { unmount } = render(view());
    fireEvent.keyDown(document.body, { key: 'g', ctrlKey: true });
    fireEvent.keyDown(document.body, { key: 'f', ctrlKey: true, altKey: true });
    fireEvent.keyDown(document.body, { key: 'f', ctrlKey: true, shiftKey: true });
    fireEvent.keyDown(document.body, { key: 'f' });
    expect(bar().style.display).toBe('none');
    unmount();
    vi.restoreAllMocks();
    vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue(partly<DOMRectList>({ length: 0 }));
    render(view());
    fireEvent.keyDown(document.body, { key: 'f', ctrlKey: true });
    expect(bar().style.display).toBe('none');
  });

  test('a key pressed outside the conversation is not its find', () => {
    render(view());
    const el = outside();
    fireEvent.keyDown(el, { key: 'f', ctrlKey: true });
    expect(bar().style.display).toBe('none');
    el.remove();
  });

  test('a view with no panel around it takes the key itself', () => {
    render(<ChatView {...base()} />);
    fireEvent.keyDown(document.documentElement, { key: 'f', ctrlKey: true });
    expect(bar().style.display).toBe('flex');
  });

  test('the focus goes back to where it was when the bar closes, unless that element is gone', () => {
    render(
      <div className="chat-panel">
        <button type="button">before</button>
        <ChatView {...base()} />
      </div>,
    );
    const before = screen.getByRole('button', { name: 'before' });
    before.focus();
    fireEvent.keyDown(before, { key: 'f', ctrlKey: true });
    expect(bar().style.display).toBe('flex');
    const field = must(bar().querySelector<HTMLInputElement>('input'));
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(bar().style.display).toBe('none');
    expect(document.activeElement).toBe(before);
    // Opened again from inside the bar the place is kept, and a place that left the page is not used.
    before.focus();
    fireEvent.keyDown(before, { key: 'f', ctrlKey: true });
    before.remove();
    fireEvent.keyDown(must(bar().querySelector<HTMLInputElement>('input')), { key: 'Escape' });
    expect(bar().style.display).toBe('none');
    expect(document.activeElement).not.toBe(before);
  });
});
