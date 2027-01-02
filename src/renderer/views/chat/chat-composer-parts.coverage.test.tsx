// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Chat composer among the small parts of the Chat: what its keys and buttons send, and the height of its field.
// Run: npx vitest run src/renderer/views/chat/chat-composer-parts.coverage.test.tsx
import { must, callsOf } from '../../../../testing/must';
import type * as React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ChatComposer } from './ChatComposer';

type Api = Record<'openExternal' | 'writeClipboard' | 'sendInput' | 'claimPrompt' | 'getSetting' | 'onGlobalSettingsChanged' | 'onTerminalNotification' | 'getAskedPermission', ReturnType<typeof vi.fn>>;
let api: Api;

beforeEach(() => {
  api = {
    openExternal: vi.fn(() => Promise.resolve()),
    writeClipboard: vi.fn(() => Promise.resolve()),
    sendInput: vi.fn(),
    claimPrompt: vi.fn(() => Promise.resolve({ waiting: null })),
    // The composer reads the Attachments switch.
    getSetting: vi.fn(() => Promise.resolve(null)),
    onGlobalSettingsChanged: vi.fn(),
    onTerminalNotification: vi.fn(),
    getAskedPermission: vi.fn(() => Promise.resolve(null)),
  };
  Object.assign(window, { api: api });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  Reflect.deleteProperty(window, 'api');
});

describe('ChatComposer', () => {
  const composer = (extra: Partial<React.ComponentProps<typeof ChatComposer>> = {}) => render(<ChatComposer sessionId="s1" cli="Claude" running activity="idle" onOpenTerminal={vi.fn()} {...extra} />);
  const field = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Message Claude' });

  test('Enter sends the text and its Enter, Shift+Enter and an input method composing do not', async () => {
    vi.useFakeTimers();
    composer();
    fireEvent.change(field(), { target: { value: 'hello  \n' } });
    fireEvent.keyDown(field(), { key: 'Enter', shiftKey: true });
    fireEvent.keyDown(field(), { key: 'Enter', isComposing: true });
    fireEvent.keyDown(field(), { key: 'a' });
    expect(api.sendInput).not.toHaveBeenCalled();
    fireEvent.keyDown(field(), { key: 'Enter' });
    await act(async () => {});
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(callsOf(api.sendInput)).toEqual([
      ['s1', 'hello'],
      ['s1', '\r'],
    ]);
    expect(field().value).toBe('');
  });

  test('Enter on an empty field, or one that is not running, sends nothing', () => {
    const { unmount } = composer();
    fireEvent.keyDown(field(), { key: 'Enter' });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    unmount();
    composer({ running: false });
    expect(field()).toBeDisabled();
    expect(field()).toHaveAttribute('placeholder', 'Claude is not running');
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(api.sendInput).not.toHaveBeenCalled();
  });

  test('the Send button sends what is written', async () => {
    vi.useFakeTimers();
    composer();
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
    fireEvent.change(field(), { target: { value: 'go' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await act(async () => {});
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(must(callsOf(api.sendInput)[0])).toEqual(['s1', 'go']);
  });

  test('while it works and nothing is written Send is Stop, and Stop presses Escape', () => {
    composer({ activity: 'busy', working: '5s' });
    expect(screen.getByText('Claude is working · 5s')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(api.sendInput).toHaveBeenCalledWith('s1', '\u001b');
    fireEvent.change(field(), { target: { value: 'wait' } });
    expect(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument();
    // With text written the strip has its own Stop.
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(api.sendInput).toHaveBeenCalledTimes(2);
  });

  test('a session that waits for an answer points to the terminal', () => {
    const onOpenTerminal = vi.fn();
    composer({ activity: 'attention', onOpenTerminal });
    fireEvent.click(screen.getByRole('button', { name: 'Open terminal' }));
    expect(onOpenTerminal).toHaveBeenCalledTimes(1);
  });

  test('a session that is not running shows no activity', () => {
    composer({ running: false, activity: 'busy' });
    expect(document.querySelector('.chat-strip')).toBeNull();
  });

  test('the field grows with its text up to a height, and scrolls beyond it', () => {
    const scrollHeight = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get');
    try {
      scrollHeight.mockReturnValue(80);
      composer();
      fireEvent.change(field(), { target: { value: 'two\nlines' } });
      expect(field().style.height).toBe('80px');
      expect(field().style.overflowY).toBe('hidden');
      scrollHeight.mockReturnValue(500);
      fireEvent.change(field(), { target: { value: 'many\nmany\nlines' } });
      expect(field().style.height).toBe('200px');
      expect(field().style.overflowY).toBe('auto');
    } finally {
      scrollHeight.mockRestore();
    }
  });
});
