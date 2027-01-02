// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Alert } from 'react-native';
import { createRoot } from 'test-renderer';

import { pressLabel } from '@/activity/testing/press';
import { clearHandoffs, takeHandoff } from '@/agents/handoff';
import { TerminalView } from '../TerminalView';

// "Ask an agent" about what is selected in the terminal.

const mockInjected: string[] = [];
const mockPush = jest.fn();
let mockCan = true;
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
  useConnection: (select: (state: unknown) => unknown) => select({ status: { state: 'online' }, desktop: { name: 'Test Mac' }, reconnect: () => {} }),
  onDesktopEvent: () => () => {},
  request: async () => ({}),
  useCapability: () => mockCan,
}));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('expo-router', () => ({ router: { push: (to: unknown) => mockPush(to) } }));
jest.mock('react-native-keyboard-controller', () => ({ useKeyboardState: () => false }));
jest.mock('@/layout/size', () => ({ ...jest.requireActual<typeof import('@/layout/size')>('@/layout/size'), useLayoutClass: () => 'compact', useWindowHeight: () => 915 }));
jest.mock('@/components/chat/OpenFile', () => ({ useFileOpener: () => ({ can: false, sheet: null }) }));
jest.mock('@/components/files/FindBar', () => ({ FindBar: () => null }));
jest.mock('@/terminal/app-active', () => ({ useAppActive: () => true }));
jest.mock('@/sessions/type-in', () => ({ typeIn: () => Promise.resolve() }));
jest.mock('@/sessions/overview-layout', () => ({ cardFontSize: () => 12 }));

const mounted: ReturnType<typeof createRoot>[] = [];
const message = (data: object) => act(async () => mockMessage({ nativeEvent: { data: JSON.stringify(data) } }));
async function show() {
  const renderer = createRoot();
  mounted.push(renderer);
  await act(async () => renderer.render(<TerminalView sessionId="s1" />));
  await act(async () => void (await new Promise((done) => setTimeout(done, 50))));
  await message({ type: 'ready' });
  return renderer;
}

beforeEach(() => {
  mockCan = true;
  mockInjected.length = 0;
  mockPush.mockClear();
  clearHandoffs();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});
afterEach(() => act(async () => mounted.splice(0).forEach((renderer) => renderer.unmount())));

describe('Ask an agent in the terminal', () => {
  it('asks the page for the selection, and opens Ask with it', async () => {
    const screen = await show();
    await pressLabel(screen, 'Ask an agent about the selection');
    expect(mockInjected.join('\n')).toContain('ax.ask()');
    await message({ type: 'ask', text: 'error: nope' });
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/agents/ask', params: { sessionId: 's1' } });
    expect(takeHandoff('ask')).toEqual({ selection: 'error: nope' });
  });

  it('says to select first, and opens nothing', async () => {
    await show();
    await message({ type: 'ask', text: '' });
    expect(Alert.alert).toHaveBeenCalledWith('Select text in the terminal first.');
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('has no button with a computer that cannot be asked', async () => {
    mockCan = false;
    const screen = await show();
    expect(screen.container.queryAll((node) => node.props.accessibilityLabel === 'Ask an agent about the selection')).toEqual([]);
  });
});
