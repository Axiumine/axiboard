// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Alert } from 'react-native';
import { createRoot } from 'test-renderer';

import GenUiScreen from '@/app/genui';
import { TimeoutError } from '@/remote/client';
import { doubtOf, useDrafts } from '@/sessions/drafts';

// What an agent's interface sends is typed into its session as a Send is: one with no answer is in doubt.

const mockRequest = jest.fn<(method: string, params: string[]) => Promise<unknown>>();
const mockShown = { sessionId: 'g1', source: 'x', title: 'Form' };
let mockMessage: (event: { nativeEvent: { data: string } }) => void;

jest.mock('@/store/connection', () => ({
  request: (method: string, params: string[]) => mockRequest(method, params),
  useConnection: (select: (state: unknown) => unknown) => select({ status: { state: 'online' }, live: { g1: { exited: false } } }),
}));
jest.mock('@/genui/store', () => ({ useGenUi: (select: (state: unknown) => unknown) => select({ shown: mockShown }) }));
jest.mock('@/projects/queries', () => ({ act: () => Promise.resolve({}) }));
jest.mock('@tanstack/react-query', () => ({ useQuery: () => ({ data: '<html></html>', error: null }) }));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null } }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('react-native-webview', () => ({
  WebView: ({ onMessage }: { onMessage: typeof mockMessage }) => {
    mockMessage = onMessage;
    return null;
  },
}));

const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
const renderer = createRoot();
const titles = () => alert.mock.calls.map(([title]) => title);
const written = () => mockRequest.mock.calls.map(([, [, data]]) => data);

async function send(text: string) {
  await act(async () => renderer.render(<GenUiScreen />));
  await act(async () => mockMessage({ nativeEvent: { data: JSON.stringify({ type: 'send', text }) } }));
  // The Enter comes a moment after the text.
  await act(async () => void (await new Promise((done) => setTimeout(done, 150))));
}

beforeEach(() => {
  useDrafts.setState({ bySession: {} });
  mockRequest.mockReset().mockResolvedValue(null);
  alert.mockClear();
});
afterEach(async () => {
  await act(async () => renderer.render(<></>));
});

describe("an agent's interface", () => {
  it('types what it sends, then Enter, and says so', async () => {
    await send('yes, do it');
    expect(written()).toEqual(['yes, do it', '\r']);
    expect(titles()).toEqual(['Sent']);
  });

  it('leaves the doubt of a Send when the computer does not answer', async () => {
    mockRequest.mockRejectedValueOnce(new TimeoutError('The computer took too long to answer.'));
    await send('yes, do it');
    expect(written()).toEqual(['yes, do it']);
    expect(titles()).toEqual(['No answer']);
    expect(doubtOf('g1')).toBeDefined();
  });
});
