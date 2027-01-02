// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Lens of the computer on a device: what stands in its place, and how what its page asks for is brought to it.
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Alert } from 'react-native';

import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { shows, tap } from '@/agents/testing/knowledge-actions';
import { textsOf } from '@/activity/testing/press';
import KnowledgeLensScreen from '@/app/knowledge/lens';
import { searchOf } from '../lens';

interface Web {
  onMessage: (event: object) => void;
  onShouldStartLoadWithRequest: (to: { url: string }) => boolean;
  source: { html: string; baseUrl: string };
}
let mockWeb: Web | null = null;
const mockInject = jest.fn<(script: string) => void>();
const mockCopy = jest.fn<(text: string) => Promise<boolean>>(async () => true);
const mockOpen = jest.fn<(url: string) => Promise<void>>(async () => {});
let mockParams: Record<string, string | string[]> = {};
jest.mock('react-native-webview', () => {
  const { useImperativeHandle } = jest.requireActual<typeof import('react')>('react');
  return {
    WebView: ({ ref, ...props }: Web & { ref: React.Ref<unknown> }) => {
      mockWeb = props;
      useImperativeHandle(ref, () => ({ injectJavaScript: (script: string) => mockInject(script) }));
      return null;
    },
  };
});
jest.mock('@/knowledge/lens-html.generated', () => ({ LENS_HTML: '<the page>' }));
jest.mock('expo-clipboard', () => ({ setStringAsync: (text: string) => mockCopy(text) }));
jest.mock('expo-linking', () => ({ openURL: (url: string) => mockOpen(url) }));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, router: {}, useLocalSearchParams: () => mockParams }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);

const lens = { enabled: true, reachable: true, port: 9749, project: 'shop', workspace: 'galaxy' };
const open = () => show(<KnowledgeLensScreen />);
const say = async (message: object) => {
  await act(async () => mockWeb!.onMessage({ nativeEvent: { data: JSON.stringify(message) } }));
  await settle();
};
const told = () => mockInject.mock.calls.map(([script]) => script);
const b64 = (text: string) => Buffer.from(text).toString('base64');

beforeEach(() => {
  newDesktop();
  mockWeb = null;
  for (const spy of [mockInject, mockCopy, mockOpen]) spy.mockClear();
  mockParams = { projectId: 'p', folder: '/demo/shop' };
  desktop.answers['open-lens'] = () => lens;
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

describe('in the place of the Lens', () => {
  it('there is what it means to turn it on, and the button that does', async () => {
    desktop.answers['open-lens'] = () => ({ ...lens, enabled: false, reachable: false });
    desktop.answers['turn-on-lens'] = () => ({ error: 'codebase-memory-mcp is not there' });
    const screen = await open();
    expect(shows(screen, 'The Lens is off')).toBe(true);
    expect(textsOf(screen).join(' ')).toContain('The Lens has no login');
    await tap(screen, 'Turn the Lens on');
    expect(shows(screen, 'codebase-memory-mcp is not there')).toBe(true);
    desktop.answers['turn-on-lens'] = () => ({ ok: true });
    desktop.answers['open-lens'] = () => ({ ...lens, reachable: false });
    await tap(screen, 'Turn the Lens on');
    expect(shows(screen, 'The Lens is not answering on port 9749')).toBe(true);
    desktop.answers['open-lens'] = () => lens;
    await tap(screen, 'Try again');
    expect(mockWeb!.source).toEqual({ html: '<the page>', baseUrl: 'https://lens.axiboard.invalid/' });
  });

  it('there is why it could not be opened, or that the computer is not there', async () => {
    desktop.answers['open-lens'] = () => ({ error: 'This folder is not of the project' });
    const screen = await open();
    expect(shows(screen, 'This folder is not of the project')).toBe(true);
    await unmountAll();
    desktop.state.status = { state: 'offline' };
    expect(shows(await open(), 'Not connected to the computer.')).toBe(true);
  });

  it('there is that its page did not start, and another try', async () => {
    const screen = await open();
    await say({ type: 'failed', message: 'The Lens did not start' });
    expect(shows(screen, 'The Lens did not start. The Code map, in the Overview, does not need it.')).toBe(true);
    await tap(screen, 'Try again');
    expect(shows(screen, 'The Lens could not be reached')).toBe(false);
    await say({ type: 'failed' });
    expect(shows(screen, 'The Lens could not be reached')).toBe(true);
  });
});

describe('the page of the Lens', () => {
  it('begins with the project and the view, and goes nowhere else', async () => {
    mockParams = { projectId: ['p'], folder: '/demo/shop', workspace: 'adr' };
    await open();
    expect(asked('open-lens')).toEqual([['p', '/demo/shop', 'adr']]);
    await say({ type: 'ready' });
    await say({ type: 'shown' });
    expect(told()).toEqual(['window.axLens.open("?project=shop&workspace=galaxy");true;']);
    expect(['https://lens.axiboard.invalid/?project=shop', 'about:blank', 'https://example.com/'].map((url) => mockWeb!.onShouldStartLoadWithRequest({ url }))).toEqual([true, true, false]);
    expect(searchOf({ ...lens, project: null })).toBe('?');
  });

  it('gets what it asks for, in the pieces it comes in', async () => {
    desktop.answers['ask-lens'] = () => ({ status: 200, type: 'application/json', id: 'a1', size: 11, base64: b64('hello') });
    desktop.answers['read-lens-piece'] = ([, from]) => ({ base64: b64('hello world'.slice(from, from + 5)) });
    await open();
    await say({ type: 'ask', id: 7, method: 'POST', path: '/rpc', body: '{}' });
    expect(asked('ask-lens')).toEqual([[{ method: 'POST', path: '/rpc', body: '{}' }]]);
    expect(asked('read-lens-piece')).toEqual([
      ['a1', 5],
      ['a1', 10],
    ]);
    expect(told()).toEqual([`window.axLens.piece(7, "${b64('hello')}");true;`, `window.axLens.piece(7, "${b64(' worl')}");true;`, `window.axLens.piece(7, "${b64('d')}");true;`, 'window.axLens.done(7, 200, "application/json");true;']);
  });

  it('opens the Lens again when the computer forgot it, once', async () => {
    let times = 0;
    desktop.answers['ask-lens'] = () => (times++ === 0 ? { error: 'The Lens was closed', isClosed: true } : { status: 204, type: '', id: null, size: 3, base64: b64('abc') });
    await open();
    await say({ type: 'ask', id: 1, method: 'GET', path: '/' });
    expect(asked('open-lens')).toHaveLength(2);
    expect(told().at(-1)).toBe('window.axLens.done(1, 204, "");true;');
  });

  it('is told what did not come, and why', async () => {
    await open();
    desktop.answers['ask-lens'] = () => ({ error: 'The Lens did not answer: refused' });
    await say({ type: 'ask', id: 1, method: 'GET', path: '/' });
    desktop.answers['ask-lens'] = () => ({ status: 200, type: '', id: 'a1', size: 9, base64: b64('abc') });
    desktop.answers['read-lens-piece'] = () => ({ error: 'This answer of the Lens is no longer there' });
    await say({ type: 'ask', id: 2, method: 'GET', path: '/' });
    desktop.answers['ask-lens'] = () => Promise.reject('gone');
    await say({ type: 'ask', id: 3, method: 'GET', path: '/' });
    expect(told().filter((script) => script.includes('fail'))).toEqual(['window.axLens.fail(1, "The Lens did not answer: refused");true;', 'window.axLens.fail(2, "This answer of the Lens is no longer there");true;', 'window.axLens.fail(3, "gone");true;']);
  });

  it('copies through the app, and a link is opened only after a yes', async () => {
    await open();
    await say({ type: 'copy', text: 'shop.orders' });
    await say({ type: 'copy' });
    expect(mockCopy.mock.calls).toEqual([['shop.orders'], ['']]);
    let says = 'Cancel';
    jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => buttons?.find(({ text }) => text === says)?.onPress?.());
    await say({ type: 'open', url: 'https://example.com/' });
    says = 'Open';
    for (const url of ['javascript:alert(1)', undefined]) await say({ type: 'open', url });
    expect(mockOpen).not.toHaveBeenCalled();
    mockOpen.mockRejectedValueOnce(new Error('no browser'));
    await say({ type: 'open', url: 'https://example.com/' });
    expect(mockOpen).toHaveBeenCalledWith('https://example.com/');
  });
});
