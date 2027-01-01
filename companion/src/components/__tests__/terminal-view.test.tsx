// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { pressLabel, pressText, textsOf } from '@/activity/testing/press';
import { TimeoutError } from '@/remote/client';
import { MIN_FIT_ROWS } from '@/terminal/defaults';
import { takeFit } from '@/terminal/fit-turn';
import { TerminalView } from '../TerminalView';

// The terminal's screen: "Fit to phone" as the computer takes its size back, through a turn of the phone and in a low
// window, and what it says without a connection. The page in the WebView is stood in for: it takes what is injected and sends its messages.

const mockInjected: string[] = [];
const mockRequest = jest.fn((method: string, ..._params: unknown[]) => Promise.resolve(method === 'unfit-terminal' ? null : {}));
const mockListeners = new Set<(event: string, args: unknown[]) => void>();
let mockStatus: { state: string; message?: string };
let mockHeight = 915;
let mockKeyboard = false;
let mockMessage: (event: { nativeEvent: { data: string } }) => void;

jest.mock('react-native-webview', () => {
  const { useImperativeHandle } = jest.requireActual<typeof import('react')>('react');
  return {
    WebView: ({ ref, onMessage }: any) => {
      useImperativeHandle(ref, () => {
        mockMessage = onMessage;
        return { injectJavaScript: (script: string) => mockInjected.push(script) };
      }, [onMessage]);
      return null;
    },
  };
});
jest.mock('@/store/connection', () => ({
  useConnection: (select: (state: unknown) => unknown) => select({ status: mockStatus, desktop: { name: 'Test Mac' }, reconnect: () => {} }),
  onDesktopEvent: (listener: (event: string, args: unknown[]) => void) => {
    mockListeners.add(listener);
    return () => mockListeners.delete(listener);
  },
  request: (method: string, params: unknown) => mockRequest(method, params),
  // A computer with no agents: the toolbar has no Ask.
  useCapability: () => false,
}));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('expo-router', () => ({ router: { push: () => {} } }));
jest.mock('react-native-keyboard-controller', () => ({ useKeyboardState: () => mockKeyboard }));
jest.mock('@/layout/size', () => ({ ...jest.requireActual<typeof import('@/layout/size')>('@/layout/size'), useLayoutClass: () => 'compact', useWindowHeight: () => mockHeight }));
jest.mock('@/components/chat/OpenFile', () => ({ useFileOpener: () => ({ can: false, sheet: null }) }));
jest.mock('@/components/files/FindBar', () => ({ FindBar: () => null }));
jest.mock('@/terminal/app-active', () => ({ useAppActive: () => true }));
jest.mock('@/sessions/type-in', () => ({ typeIn: () => Promise.resolve() }));
jest.mock('@/sessions/overview-layout', () => ({ cardFontSize: () => 12 }));

const BANNER = 'Also resizes the terminal on Test Mac';
const REMOVED = 'This phone was removed on the computer. Pair it again.';

const mounted: ReturnType<typeof createRoot>[] = [];
const later = () => act(async () => void (await new Promise((done) => setTimeout(done, 50))));

async function show(props: Partial<Parameters<typeof TerminalView>[0]> = {}) {
  const renderer = createRoot();
  mounted.push(renderer);
  await act(async () => renderer.render(<TerminalView sessionId="s1" {...props} />));
  // The page comes a frame after the spinner.
  await later();
  await message({ type: 'ready' });
  return renderer;
}

async function message(data: object) {
  await act(async () => mockMessage({ nativeEvent: { data: JSON.stringify(data) } }));
}

async function hear(event: string, ...args: unknown[]) {
  await act(async () => {
    for (const listener of mockListeners) listener(event, args);
  });
}

const fitSwitch = (renderer: ReturnType<typeof createRoot>) => renderer.container.queryAll((node) => node.props.accessibilityRole === 'switch' && node.props.accessibilityLabel === 'Fit to phone')[0];

/** Fit to phone on, and the computer's terminal at the phone's size. */
async function fitted() {
  const renderer = await show();
  expect(await pressText(renderer, 'Fit to phone')).toBe(true);
  await message({ type: 'measure', cols: 45, rows: 30 });
  await hear('terminal-size', 's1', 45, 30);
  mockInjected.length = 0;
  mockRequest.mockClear();
  return renderer;
}

/** The page goes, as it does when a turn of the phone builds it again. */
async function close(renderer: ReturnType<typeof createRoot>) {
  mounted.splice(mounted.indexOf(renderer), 1);
  await act(async () => renderer.unmount());
  mockInjected.length = 0;
  mockRequest.mockClear();
}

const checked = (renderer: ReturnType<typeof createRoot>) => fitSwitch(renderer).props.accessibilityState.checked;

beforeEach(() => {
  mockStatus = { state: 'online' };
  mockHeight = 915;
  mockKeyboard = false;
  mockInjected.length = 0;
  mockRequest.mockClear();
});

afterEach(async () => {
  await act(async () => {
    for (const renderer of mounted.splice(0)) renderer.unmount();
  });
  // A switch left on would be taken by the next test's terminal.
  takeFit('s1');
});

describe('Fit to phone', () => {
  it('stays on while the terminal has the size the phone asked for', async () => {
    const renderer = await fitted();
    await hear('terminal-size', 's1', 45, 30);
    expect(fitSwitch(renderer).props.accessibilityState.checked).toBe(true);
    expect(textsOf(renderer)).toContain(BANNER);
  });

  it.each([
    ['a new size', () => hear('terminal-size', 's1', 168, 48)],
    ['the size of a replay', () => hear('terminal-reset', 's1', 'text', 4, { cols: 168, rows: 48 })],
  ])('goes off when the computer takes the size back: %s', async (_name, takesBack) => {
    const renderer = await fitted();
    await takesBack();
    expect(fitSwitch(renderer).props.accessibilityState.checked).toBe(false);
    expect(textsOf(renderer)).not.toContain(BANNER);
    expect(mockInjected[0]).toBe('ax.unfit();true;');
    // The computer's terminal has the size it wants: nothing is asked of it.
    expect(mockRequest).not.toHaveBeenCalled();
    // And it can be turned on again.
    expect(await pressText(renderer, 'Fit to phone')).toBe(true);
    expect(fitSwitch(renderer).props.accessibilityState.checked).toBe(true);
  });
});

describe('Refresh', () => {
  const REFRESH = 'Refresh the terminal';
  const asked = () => mockRequest.mock.calls.map(([method, params]) => [method, ...(params as unknown[])]);
  const drawn = () => act(async () => void (await new Promise((done) => setTimeout(done, 150))));
  /** On screen, with the computer's terminal 168 columns wide. */
  async function sized(props: Parameters<typeof show>[0], meta: object = {}) {
    const renderer = await show(props);
    await hear('terminal-reset', 's1', 'text', 4, { cols: 168, rows: 48, ...meta });
    await message({ type: 'size', cols: 168, rows: 48, width: 900 });
    mockRequest.mockClear();
    return renderer;
  }

  it.each([
    ['in the tools over a terminal', {}],
    ['in a card of the overview', { card: true }],
  ])('starts from a replay and has the program draw its screen again: %s', async (_name, props) => {
    expect(await pressLabel(await sized(props), REFRESH)).toBe(true);
    await drawn();
    expect(asked()).toEqual([
      ['attach-terminal', 's1'],
      ['fit-terminal', 's1', 169, 48],
      ['unfit-terminal', 's1'],
    ]);
  });

  it('gives a shell the replay alone', async () => {
    expect(await pressLabel(await sized({ card: true }, { plain: true }), REFRESH)).toBe(true);
    await drawn();
    expect(asked()).toEqual([['attach-terminal', 's1']]);
  });

  it('keeps the size of the phone while it is fitted to it', async () => {
    const renderer = await fitted();
    await message({ type: 'size', cols: 45, rows: 30, width: 360 });
    expect(await pressLabel(renderer, REFRESH)).toBe(true);
    await drawn();
    expect(asked()).toEqual([
      ['attach-terminal', 's1'],
      ['fit-terminal', 's1', 46, 30],
      ['fit-terminal', 's1', 45, 30],
    ]);
    expect(fitSwitch(renderer).props.accessibilityState.checked).toBe(true);
  });

  it('says why when the computer cannot', async () => {
    const renderer = await sized({});
    mockRequest.mockImplementationOnce(() => Promise.reject(new Error('This session is not running')));
    expect(await pressLabel(renderer, REFRESH)).toBe(true);
    await drawn();
    expect(textsOf(renderer)).toContain('This session is not running');
  });

  it('is not in a card without a connection', async () => {
    mockStatus = { state: 'rejected', message: REMOVED };
    expect(await pressLabel(await show({ card: true }), REFRESH)).toBe(false);
  });
});

describe('a terminal the computer did not answer in time', () => {
  const SLOW = 'The computer took too long to answer.';

  /** On screen with an attach that gave up waiting, and what lets its answer come after all. */
  async function unanswered() {
    let answer!: () => void;
    const late = new Promise<void>((resolve) => {
      answer = resolve;
    });
    mockRequest.mockImplementationOnce(() => Promise.reject(new TimeoutError(SLOW, late)));
    const renderer = await show();
    expect(textsOf(renderer)).toContain(SLOW);
    return { renderer, answer };
  }

  it('says so no longer once the answer comes late', async () => {
    const { renderer, answer } = await unanswered();
    await act(async () => answer());
    expect(textsOf(renderer)).not.toContain(SLOW);
  });

  it.each([
    ['output', () => hear('terminal-data', 's1', 'got: hello', 5)],
    ['a replay', () => hear('terminal-reset', 's1', 'text', 4, { cols: 80, rows: 24 })],
  ])('says so no longer once it is live: %s', async (_name, arrives) => {
    const { renderer } = await unanswered();
    await arrives();
    expect(textsOf(renderer)).not.toContain(SLOW);
  });

  it('goes on saying what the computer refused while output arrives', async () => {
    mockRequest.mockImplementationOnce(() => Promise.reject(new Error('This session is not running')));
    const renderer = await show();
    await hear('terminal-data', 's1', 'more', 6);
    expect(textsOf(renderer)).toContain('This session is not running');
  });
});

describe('a terminal without a connection', () => {
  it('says what the connection is doing', async () => {
    mockStatus = { state: 'rejected', message: REMOVED };
    expect(textsOf(await show())).toEqual(expect.arrayContaining([REMOVED, 'Pair again']));
  });

  it.each([
    ['a card of the overview', { card: true }],
    ['a terminal under a screen that says it', { underBanner: true }],
  ])('leaves it to what is around it: %s', async (_name, props) => {
    mockStatus = { state: 'rejected', message: REMOVED };
    expect(textsOf(await show(props))).not.toContain(REMOVED);
  });
});

describe('Fit to phone on a phone that is turned', () => {
  it('asks for no fewer rows than a program can work with', async () => {
    await fitted();
    await message({ type: 'measure', cols: 90, rows: 5 });
    expect(mockRequest).toHaveBeenCalledWith('fit-terminal', ['s1', 90, MIN_FIT_ROWS]);
  });

  it('stays on through the turn, and takes the new size', async () => {
    await close(await fitted());
    mockHeight = 411;
    const turned = await show();
    expect(mockInjected).toContain('ax.measure();true;');
    await message({ type: 'measure', cols: 90, rows: 20 });
    expect(mockRequest).toHaveBeenCalledWith('fit-terminal', ['s1', 90, 20]);
    expect(await pressLabel(turned, 'Show the terminal tools')).toBe(true);
    expect(checked(turned)).toBe(true);
  });

  it('stays off after a turn when it was switched off', async () => {
    const renderer = await fitted();
    await pressText(renderer, 'Fit to phone');
    await close(renderer);
    expect(checked(await show())).toBe(false);
    expect(mockInjected).not.toContain('ax.measure();true;');
  });

  it.each([
    ['a card of the overview', { card: true }],
    ['a view built out of sight', { visible: false }],
  ])('is left for the view that is seen by %s, built before it', async (_name, props) => {
    await close(await fitted());
    await show(props);
    expect(mockInjected).not.toContain('ax.measure();true;');
    await show();
    expect(mockInjected).toContain('ax.measure();true;');
  });

  it('goes off when the turned page has no connection', async () => {
    await close(await fitted());
    mockStatus = { state: 'rejected', message: REMOVED };
    expect(checked(await show())).toBe(false);
  });
});

describe('the terminal in a low window', () => {
  it('has its tools and the note behind a button', async () => {
    mockHeight = 411;
    const renderer = await show();
    expect(fitSwitch(renderer)).toBeUndefined();
    expect(await pressLabel(renderer, 'Show the terminal tools')).toBe(true);
    expect(await pressText(renderer, 'Fit to phone')).toBe(true);
    expect(textsOf(renderer)).toContain(BANNER);
    expect(await pressLabel(renderer, 'Hide the terminal tools')).toBe(true);
    expect(fitSwitch(renderer)).toBeUndefined();
    expect(textsOf(renderer)).not.toContain(BANNER);
  });

  it('puts the tools away for the find bar', async () => {
    mockHeight = 411;
    const renderer = await show();
    await pressLabel(renderer, 'Show the terminal tools');
    expect(await pressLabel(renderer, 'Find in terminal')).toBe(true);
    expect(fitSwitch(renderer)).toBeUndefined();
    expect(await pressLabel(renderer, 'Show the terminal tools')).toBe(true);
    expect(fitSwitch(renderer)).toBeDefined();
  });

  it('has no button while the keyboard is open', async () => {
    mockHeight = 411;
    mockKeyboard = true;
    const renderer = await show();
    expect(await pressLabel(renderer, 'Show the terminal tools')).toBe(false);
  });

  it('has no button in a window that is not low', async () => {
    const renderer = await show();
    expect(await pressLabel(renderer, 'Show the terminal tools')).toBe(false);
    expect(fitSwitch(renderer)).toBeDefined();
  });
});

describe('the text size', () => {
  it('outlives a turn of the phone, and is in the page before it measures for Fit', async () => {
    const renderer = await show({ sessionId: 's-size' });
    expect(await pressLabel(renderer, 'Larger text, size 12')).toBe(true);
    expect(await pressText(renderer, 'Fit to phone')).toBe(true);
    await close(renderer);
    await show({ sessionId: 's-size' });
    const size = mockInjected.indexOf('ax.fontSize(13);true;');
    expect(size).toBeGreaterThanOrEqual(0);
    expect(mockInjected.indexOf('ax.measure();true;')).toBeGreaterThan(size);
  });
});
