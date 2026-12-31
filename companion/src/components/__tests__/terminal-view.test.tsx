// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { pressLabel, pressText, textsOf } from '@/activity/testing/press';
import { TerminalView } from '../TerminalView';

// The terminal's screen: "Fit to phone" as the computer takes its size back, and what it says without a connection.
// The page in the WebView is stood in for: it takes what is injected and sends its messages.

const mockInjected: string[] = [];
const mockRequest = jest.fn((method: string, ..._params: unknown[]) => Promise.resolve(method === 'unfit-terminal' ? null : {}));
const mockListeners = new Set<(event: string, args: unknown[]) => void>();
let mockStatus: { state: string; message?: string };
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
jest.mock('react-native-keyboard-controller', () => ({ useKeyboardState: () => false }));
jest.mock('@/layout/size', () => ({ useLayoutClass: () => 'compact' }));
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

beforeEach(() => {
  mockStatus = { state: 'online' };
  mockInjected.length = 0;
  mockRequest.mockClear();
});

afterEach(async () => {
  await act(async () => {
    for (const renderer of mounted.splice(0)) renderer.unmount();
  });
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
