// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it, vi } from 'vitest';
import { actionToMessage, actionUrl, handleGenUiAction } from './actions';

describe('actionToMessage', () => {
  it('sends the button message alone', () => {
    expect(actionToMessage({ type: 'continue_conversation', humanFriendlyMessage: 'Approve' })).toBe('Approve');
  });

  it('adds the values of the form, one `name: value` per line', () => {
    const formState = { deploy: { env: { value: 'staging', componentType: 'Select' }, notes: { value: 'ship it', componentType: 'Input' } } };
    expect(actionToMessage({ type: 'continue_conversation', humanFriendlyMessage: 'Deploy', formName: 'deploy', formState } as never))
      .toBe('Deploy\nenv: staging\nnotes: ship it');
  });

  it('writes lists, booleans, numbers and $variables, and leaves empty values out', () => {
    const formState = {
      f: { tags: { value: ['a', 'b'] }, urgent: { value: true }, count: { value: 3 }, empty: { value: '' }, none: { value: null }, nothing: { value: [] } },
      $mode: 'fast',
    };
    expect(actionToMessage({ type: 'continue_conversation', humanFriendlyMessage: 'Go', formState }))
      .toBe('Go\ntags: a, b\nurgent: true\ncount: 3\nmode: fast');
  });

  it('keeps each value on one line', () => {
    const formState = { f: { text: { value: 'one\ntwo\r\nthree' } } };
    expect(actionToMessage({ type: 'continue_conversation', humanFriendlyMessage: 'Send', formState })).toBe('Send\ntext: one / two / three');
  });

  it('ends with the context of the action', () => {
    expect(actionToMessage({ type: 'continue_conversation', humanFriendlyMessage: 'Pick', params: { context: 'item 7' } })).toBe('Pick\ncontext: item 7');
    expect(actionToMessage({ type: 'continue_conversation', humanFriendlyMessage: 'Pick', params: { context: { id: 7 } } })).toBe('Pick\ncontext: {"id":7}');
  });

  it('is null for another action, and for one with nothing to say', () => {
    expect(actionToMessage({ type: 'open_url', humanFriendlyMessage: 'x', params: { url: 'https://example.com' } })).toBeNull();
    expect(actionToMessage({ type: 'custom', humanFriendlyMessage: 'x' })).toBeNull();
    expect(actionToMessage({ type: 'continue_conversation', humanFriendlyMessage: '  ' })).toBeNull();
    expect(actionToMessage({ type: 'continue_conversation' })).toBeNull();
  });
});

describe('actionUrl', () => {
  it('accepts http and https only', () => {
    expect(actionUrl({ type: 'open_url', params: { url: 'https://example.com/a?b=1' } })).toBe('https://example.com/a?b=1');
    expect(actionUrl({ type: 'open_url', params: { url: 'http://example.com' } })).toBe('http://example.com/');
    for (const url of ['javascript:alert(1)', 'file:///etc/passwd', 'axiboard://pair', '/relative', '', 42]) {
      expect(actionUrl({ type: 'open_url', params: { url } })).toBeNull();
    }
    expect(actionUrl({ type: 'open_url' })).toBeNull();
    expect(actionUrl({ type: 'continue_conversation', params: { url: 'https://example.com' } })).toBeNull();
  });
});

describe('handleGenUiAction', () => {
  it('sends the message of a continue_conversation', () => {
    const onSend = vi.fn();
    handleGenUiAction({ type: 'continue_conversation', humanFriendlyMessage: 'Yes' }, { onSend });
    expect(onSend).toHaveBeenCalledWith('Yes');
  });

  it('opens an http link outside the app, and nothing else', () => {
    const openExternal = vi.fn();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    handleGenUiAction({ type: 'open_url', params: { url: 'https://example.com' } }, { openExternal });
    handleGenUiAction({ type: 'open_url', params: { url: 'file:///etc/passwd' } }, { openExternal });
    expect(openExternal).toHaveBeenCalledTimes(1);
    expect(openExternal).toHaveBeenCalledWith('https://example.com/');
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('ignores another action with a warning', () => {
    const onSend = vi.fn();
    const openExternal = vi.fn();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    handleGenUiAction({ type: 'mystery', humanFriendlyMessage: 'x' }, { onSend, openExternal });
    expect(onSend).not.toHaveBeenCalled();
    expect(openExternal).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
