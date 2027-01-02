// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Previous prompt, Next prompt and the Prompts list of the Chat: what counts as a request, where a step goes, the earlier
// messages it loads, the list that never looks complete when it is not, the shortcuts and the switch.
import { useState } from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../transcript/text', () => ({ renderJsonlText: (text: string) => `<p>${text}</p>` }));
vi.mock('../genui/genui-dialog', () => ({ openGenUiDialog: vi.fn() }));
vi.mock('../../genui/GenUiView', () => ({ GenUiView: () => <div /> }));
vi.mock('../../terminal/platform', () => ({ platformIsMac: () => false }));

import type { ChatItem } from '../../../../shared/src/chat/transcript';
import { must } from '../../../../testing/must';
import { partly } from '../../../../testing/stand-in';
import { resetKeymapForTests } from '../../app/keymap/keymap';
import { ChatView } from './ChatView';
import { PromptList } from './PromptList';
import { promptSteps } from './prompt-steps';
import { promptsOf } from '../../../../shared/src/chat/prompts';
import type { ChatScroll } from './useChatScroll';
import { usePromptNav } from './usePromptNav';

const user = (id: string, text: string): ChatItem => ({ kind: 'user', id, text });
const assistant = (id: string): ChatItem => ({ kind: 'assistant', id, text: 'ok' });
const image = { uri: 'data:image/png;base64,0', mediaType: 'image/png' };

type Listener = Parameters<typeof window.api.onGlobalSettingsChanged>[0];
let saved: Record<string, unknown>;
let listeners: Listener[];
/** Where each request starts in the whole conversation; the view shows 300 of 1000. */
let starts: Record<string, number>;

beforeEach(() => {
  saved = {};
  listeners = [];
  starts = { u1: 0, u2: 300, u3: 600 };
  window.api = partly<typeof window.api>({
    getSetting: vi.fn(() => Promise.resolve(saved)),
    onGlobalSettingsChanged: (listener: Listener) => {
      listeners.push(listener);
      return () => {};
    },
  });
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue(partly<DOMRectList>({ length: 1 }));
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function rect(this: HTMLElement) {
    const id = this.dataset.prompt;
    const scroller = document.querySelector<HTMLElement>('.chat-scroll');
    const top = id ? (starts[id] ?? 0) - (scroller?.scrollTop ?? 0) : 0;
    return partly<DOMRect>({ top, bottom: top, left: 0, right: 0, width: 0, height: 0 });
  });
});
afterEach(() => {
  cleanup();
  resetKeymapForTests();
  vi.restoreAllMocks();
});

const ITEMS = [user('u1', 'first'), assistant('a1'), user('u2', 'second\n  request'), assistant('a2'), user('u3', 'third')];

type Page = { items: ChatItem[]; earlier: number };

/** The view over a transcript that loads its pages as useChatTranscript does: loading first, then the page. */
function Harness({ pages, asked, fail = false, gate = () => Promise.resolve() }: Readonly<{ pages: Page[]; asked: number[]; fail?: boolean; gate?: () => Promise<void> }>) {
  const [at, setAt] = useState(0);
  const [loading, setLoading] = useState(false);
  const page = must(pages[at]);
  const load = (count: number): void => {
    asked.push(count);
    setLoading(true);
    void gate().then(() => {
      if (!fail) setAt((n) => n + 1);
      setLoading(false);
    });
  };
  return (
    <div className="chat-panel">
      <ChatView items={page.items} earlier={page.earlier} loadingEarlier={loading} onLoadEarlier={load} error="" busy={false} active={false} sessionId="s1" />
    </div>
  );
}

const scroller = () => must(document.querySelector<HTMLElement>('.chat-scroll'));

/** A scroller of 1000 by 300, put at `scrollTop`. */
function lay(scrollTop: number, height = 1000) {
  const state = { scrollTop, height };
  Object.defineProperty(scroller(), 'scrollHeight', { configurable: true, get: () => state.height });
  Object.defineProperty(scroller(), 'clientHeight', { configurable: true, get: () => 300 });
  Object.defineProperty(scroller(), 'scrollTop', {
    configurable: true,
    get: () => state.scrollTop,
    set: (value: number) => {
      state.scrollTop = Math.max(0, Math.min(value, state.height - 300));
    },
  });
  return state;
}

/** Does it and lets what it started come back. */
const settle = (run: () => void = () => {}) =>
  act(() => {
    run();
    return Promise.resolve();
  });
const press = (name: RegExp | string) =>
  settle(() => {
    fireEvent.click(screen.getByRole('button', { name }));
  });
const key = (code: 'Comma' | 'Period', extra: Partial<KeyboardEventInit> = {}) =>
  settle(() => {
    fireEvent.keyDown(document.body, { key: code === 'Comma' ? '<' : '>', code, ctrlKey: true, shiftKey: true, ...extra });
  });

async function mount(pages: Page[] = [{ items: ITEMS, earlier: 0 }], options: { fail?: boolean } = {}) {
  const asked: number[] = [];
  const view = render(<Harness pages={pages} asked={asked} fail={options.fail ?? false} />);
  await settle();
  return { ...view, asked };
}

test('the requests are the messages and commands of the user, on one line, images said as such', () => {
  const items: ChatItem[] = [
    user('u', 'one\n\ttwo '),
    { kind: 'command', id: 'c', text: '/review src' },
    assistant('a'),
    { kind: 'user', id: 'i', text: '', images: [image] },
    { kind: 'user', id: 'j', text: '', images: [image, image] },
    user('x', '[Request interrupted by user]'),
    { kind: 'compact', id: 'k', text: 'summary' },
    { kind: 'user', id: 't', text: 'timed', time: '2026-03-01T10:00:00Z' },
  ];
  expect(promptsOf(items).map((prompt) => prompt.label)).toEqual(['one two', '/review src', 'Image', '2 images', 'timed']);
  expect(promptsOf(items).at(-1)?.time).toBe(Date.parse('2026-03-01T10:00:00Z'));
});

describe('Previous and Next prompt', () => {
  test('go to the request before or after what is in view, detached from the bottom until Jump to latest', async () => {
    const { rerender, asked } = await mount();
    const state = lay(700);
    await press(/Previous prompt/);
    expect(state.scrollTop).toBe(592);
    await press(/Previous prompt/);
    expect(state.scrollTop).toBe(292);
    // Its own scroll event does not make it follow again, and new rows leave it where it is.
    fireEvent.scroll(scroller());
    expect(screen.getByRole('button', { name: /Jump to latest/ })).toBeTruthy();
    state.height = 1200;
    rerender(<Harness pages={[{ items: [...ITEMS, assistant('a3')], earlier: 0 }]} asked={asked} />);
    expect(state.scrollTop).toBe(292);
    await press(/Next prompt/);
    expect(state.scrollTop).toBe(592);
    scroller().scrollTo = () => {
      state.scrollTop = 900;
      fireEvent.scroll(scroller());
    };
    await press(/Jump to latest/);
    expect(screen.queryByRole('button', { name: /Jump to latest/ })).toBeNull();
  });

  test('a request near the bottom leaves the view detached, and one at the bottom does not', async () => {
    await mount();
    starts.u3 = 690;
    const state = lay(100);
    await press(/Next prompt/);
    expect(state.scrollTop).toBe(292);
    await press(/Next prompt/);
    fireEvent.scroll(scroller());
    expect(state.scrollTop).toBe(682);
    expect(screen.getByRole('button', { name: /Jump to latest/ })).toBeTruthy();
    starts.u3 = 900;
    await press(/Next prompt/);
    expect(state.scrollTop).toBe(700);
    expect(screen.queryByRole('button', { name: /Jump to latest/ })).toBeNull();
  });

  test('Next with nothing after goes to the latest', async () => {
    await mount();
    lay(700);
    const scrollTo = vi.fn();
    scroller().scrollTo = scrollTo;
    await press(/Next prompt/);
    expect(scrollTo).toHaveBeenCalledWith({ top: 1000, behavior: 'smooth' });
  });

  test('before the oldest request loaded, earlier messages are asked for until one comes, then it goes there', async () => {
    const { asked } = await mount([
      { items: [assistant('a0'), user('u3', 'third')], earlier: 150 },
      { items: [assistant('b0'), assistant('a0'), user('u3', 'third')], earlier: 50 },
      { items: ITEMS, earlier: 0 },
    ]);
    starts = { u1: 0, u2: 300, u3: 600 };
    const state = lay(592);
    await press(/Previous prompt/);
    await settle();
    expect(asked).toEqual([100, 50]);
    expect(state.scrollTop).toBe(292);
  });

  test('gives up when nothing comes, when there is nothing more and when the user went elsewhere', async () => {
    const failed = await mount([{ items: [user('u3', 'third')], earlier: 20 }], { fail: true });
    lay(0);
    await press(/Previous prompt/);
    expect(failed.asked).toEqual([20]);
    cleanup();

    const none = await mount([
      { items: [assistant('a0')], earlier: 5 },
      { items: [assistant('a0')], earlier: 0 },
    ]);
    lay(0);
    await press(/Previous prompt/);
    expect(none.asked).toEqual([5]);
    expect(screen.queryByRole('button', { name: /Previous prompt/ })).toBeNull();
    cleanup();

    await mount([
      { items: [user('u3', 'third')], earlier: 20 },
      { items: ITEMS, earlier: 0 },
    ]);
    const state = lay(0);
    scroller().scrollTo = vi.fn();
    await settle(() => {
      fireEvent.click(screen.getByRole('button', { name: /Previous prompt/ }));
      fireEvent.click(screen.getByRole('button', { name: /Next prompt/ }));
    });
    await settle();
    expect(state.scrollTop).toBe(0);
  });
});

/** A chat whose earlier messages come in when the test says so. */
async function mountHeld(pages: Page[]) {
  const waiting: (() => void)[] = [];
  render(
    <Harness
      pages={pages}
      asked={[]}
      gate={() =>
        new Promise<void>((done) => {
          waiting.push(done);
        })
      }
    />,
  );
  await settle();
  const release = () =>
    settle(() => {
      must(waiting.shift())();
    });
  return { release };
}

const OLDEST = [assistant('a0'), user('u3', 'third')];

describe('while earlier messages are on their way', () => {
  test('what is in view stays in place through one load after another', async () => {
    const { release } = await mountHeld([
      { items: OLDEST, earlier: 300 },
      { items: [assistant('b0'), ...OLDEST], earlier: 200 },
      { items: [assistant('c0'), assistant('b0'), ...OLDEST], earlier: 0 },
    ]);
    const state = lay(0);
    await press(/Previous prompt/);
    state.height = 2000;
    await release();
    expect(state.scrollTop).toBe(1000);
    state.height = 3000;
    await release();
    expect(state.scrollTop).toBe(2000);
  });

  const byHand: [string, () => void][] = [
    ['the wheel', () => fireEvent.wheel(scroller())],
    ['the scroll bar', () => fireEvent.pointerDown(scroller())],
    ['a key in the chat', () => fireEvent.keyDown(scroller(), { key: 'PageUp' })],
    ['a key with the focus on nothing', () => fireEvent.keyDown(document.body, { key: 'ArrowUp' })],
  ];
  test.each(byHand)('scrolled with %s, Previous prompt gives way', async (_how, scrollIt) => {
    const { release } = await mountHeld([
      { items: OLDEST, earlier: 20 },
      { items: ITEMS, earlier: 0 },
    ]);
    const state = lay(0);
    await press(/Previous prompt/);
    await settle(() => {
      scrollIt();
      state.scrollTop = 700;
      fireEvent.scroll(scroller());
    });
    state.height = 2000;
    await release();
    expect(state.scrollTop).toBe(1700);
  });

  test('gone to a match of the search, Previous prompt gives way', async () => {
    const { release } = await mountHeld([
      { items: OLDEST, earlier: 20 },
      { items: ITEMS, earlier: 0 },
    ]);
    const state = lay(0);
    await press(/Previous prompt/);
    await settle(() => {
      fireEvent.keyDown(document.body, { key: 'f', ctrlKey: true });
    });
    fireEvent.change(screen.getByPlaceholderText('Find'), { target: { value: 'third' } });
    await waitFor(() => {
      expect(screen.getByText('1 of 1')).toBeTruthy();
    });
    state.height = 2000;
    await release();
    expect(state.scrollTop).toBe(1000);
  });

  test('a key that does not scroll the chat leaves it waiting', async () => {
    const { release } = await mountHeld([
      { items: OLDEST, earlier: 20 },
      { items: ITEMS, earlier: 0 },
    ]);
    const state = lay(0);
    const box = document.body.appendChild(document.createElement('textarea'));
    await press(/Previous prompt/);
    await settle(() => {
      fireEvent.keyDown(box, { key: 'ArrowUp' });
      fireEvent.keyDown(document.body, { key: 'a' });
    });
    await release();
    expect(state.scrollTop).toBe(292);
    box.remove();
  });
});

describe('the shortcuts', () => {
  test('step while the chat is on screen, not on a repeat or under a dialog', async () => {
    await mount();
    const state = lay(700);
    await key('Comma');
    expect(state.scrollTop).toBe(592);
    await key('Comma', { repeat: true });
    const dialog = document.body.appendChild(document.createElement('div'));
    dialog.className = 'quick-open-overlay';
    await key('Comma');
    dialog.remove();
    expect(state.scrollTop).toBe(592);
    await key('Comma');
    await key('Period');
    expect(state.scrollTop).toBe(592);
    vi.mocked(HTMLElement.prototype.getClientRects).mockReturnValue(partly<DOMRectList>({ length: 0 }));
    await key('Comma');
    expect(state.scrollTop).toBe(592);
  });

  test('the palette steps through the same way, while a chat is drawn', async () => {
    const { unmount } = await mount();
    const state = lay(700);
    act(() => must(promptSteps.run)(-1));
    expect(state.scrollTop).toBe(592);
    unmount();
    expect(promptSteps.run).toBeNull();
  });
});

describe('the Prompts list', () => {
  const rows = () => [...document.querySelectorAll<HTMLElement>('.chat-prompt')];

  test('lists the requests, is used from the keyboard and goes to the one chosen', async () => {
    await mount();
    const state = lay(700);
    await press('Prompts');
    expect(rows().map((row) => row.textContent)).toEqual(['first', 'second request', 'third']);
    expect(screen.queryByText(/not complete/)).toBeNull();
    expect(document.activeElement).toBe(rows()[2]);
    const move = (name: string) => fireEvent.keyDown(must(document.activeElement), { key: name });
    move('ArrowDown');
    expect(document.activeElement).toBe(rows()[0]);
    move('ArrowUp');
    move('ArrowUp');
    expect(document.activeElement).toBe(rows()[1]);
    move('Home');
    move('ArrowUp');
    move('End');
    move('a');
    expect(document.activeElement).toBe(rows()[2]);
    move('Home');
    fireEvent.click(must(document.activeElement));
    expect(state.scrollTop).toBe(0);
    expect(rows()).toEqual([]);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Prompts' }));
  });

  test('closes with Escape, from its button and with a click outside', async () => {
    await mount();
    lay(0);
    await press('Prompts');
    fireEvent.keyDown(must(document.activeElement), { key: 'Escape' });
    expect(rows()).toEqual([]);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Prompts' }));
    await press('Prompts');
    await press('Prompts');
    expect(rows()).toEqual([]);
    await press('Prompts');
    await act(
      () =>
        new Promise<void>((done) => {
          setTimeout(done, 0);
        }),
    );
    fireEvent.mouseDown(document.body);
    expect(rows()).toEqual([]);
  });

  test('closes when Tab takes the focus out of it, not while it moves inside', async () => {
    await mount([{ items: ITEMS, earlier: 7 }]);
    lay(0);
    const button = () => screen.getByRole('button', { name: 'Prompts' });
    const tab = (shiftKey = false) => fireEvent.keyDown(must(document.activeElement), { key: 'Tab', shiftKey });
    await press('Prompts');
    fireEvent.keyDown(must(document.activeElement), { key: 'Home' });
    tab();
    tab(true);
    expect(rows()).toHaveLength(3);
    fireEvent.keyDown(must(document.activeElement), { key: 'End' });
    // Not prevented: the browser goes on from the button.
    expect(tab()).toBe(true);
    expect(rows()).toEqual([]);
    expect(document.activeElement).toBe(button());
    await press('Prompts');
    must(document.querySelector<HTMLElement>('.chat-prompts-missing button')).focus();
    tab(true);
    expect(rows()).toEqual([]);
    expect(document.activeElement).toBe(button());
  });

  test('says when older requests are missing and loads them', async () => {
    const { asked } = await mount([
      { items: [assistant('a0')], earlier: 7 },
      { items: ITEMS, earlier: 0 },
    ]);
    lay(0);
    await press('Prompts');
    expect(screen.getByText(/not complete/)).toBeTruthy();
    expect(screen.getByText('No prompts in the messages loaded.')).toBeTruthy();
    const list = screen.getByRole('dialog', { name: 'Prompts' });
    expect(document.activeElement).toBe(list);
    // The conversation has its own button for them too.
    await settle(() => {
      fireEvent.click(must(screen.getAllByRole('button', { name: /Load 7 earlier messages/ }).at(-1)));
    });
    expect(asked).toEqual([7]);
    expect(screen.queryByText(/not complete/)).toBeNull();
    expect(rows()).toHaveLength(3);
  });

  test('shows the time of a request, and says it is not complete with no way to load more', () => {
    const anchor = document.body.appendChild(document.createElement('button'));
    render(<PromptList anchor={anchor} prompts={[{ id: 'u1', label: 'first', time: Date.parse('2020-03-01T10:00:00Z') }]} earlier={3} loadingEarlier={false} onLoadEarlier={undefined} onPick={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText(/2020/)).toBeTruthy();
    expect(screen.getByText(/not complete/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Load/ })).toBeNull();
    anchor.remove();
  });

  test('with nothing typed by the user and nothing older there is no bar', async () => {
    await mount([{ items: [assistant('a0')], earlier: 0 }]);
    expect(screen.queryByRole('button', { name: 'Prompts' })).toBeNull();
  });
});

test('a view with no conversation drawn goes nowhere', () => {
  const scroll = partly<ChatScroll>({ jump: vi.fn(), leave: vi.fn(), moves: { current: 0 } });
  const props = { scroller: { current: null }, scroll, earlier: 0, loadingEarlier: false, onLoadEarlier: undefined };
  const { result } = renderHook(() => usePromptNav(promptsOf(ITEMS), props));
  act(() => {
    result.current.step(1);
    result.current.goTo('u1');
  });
  expect(scroll.jump).not.toHaveBeenCalled();
  expect(scroll.leave).not.toHaveBeenCalled();
});

test('switched off there is no button, shortcut or step, and it applies at once', async () => {
  saved = { promptNavigation: false };
  await mount();
  const state = lay(700);
  expect(screen.queryByRole('button', { name: /prompt/i })).toBeNull();
  await key('Comma');
  expect(state.scrollTop).toBe(700);
  expect(promptSteps.run).toBeNull();
  act(() => listeners.forEach((listener) => listener({ settings: {}, changed: ['promptNavigation'] })));
  expect(screen.getByRole('button', { name: 'Prompts' })).toBeTruthy();
});
