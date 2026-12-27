// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it, vi } from 'vitest';
import { actionToMessage, actionUrl, handleGenUiAction } from './actions';
import { partly } from '../../../testing/stand-in';

describe('actionToMessage', () => {
  it('sends the button message alone', () => {
    expect(actionToMessage({ type: 'continue_conversation', humanFriendlyMessage: 'Approve' })).toBe('Approve');
  });

  it('adds the values of the form, one `name: value` per line', () => {
    const formState = { deploy: { env: { value: 'staging', componentType: 'Select' }, notes: { value: 'ship it', componentType: 'Input' } } };
    expect(actionToMessage(partly({ type: 'continue_conversation', humanFriendlyMessage: 'Deploy', formName: 'deploy', formState }))).toBe('Deploy\nenv: staging\nnotes: ship it');
  });

  it('writes lists, booleans, numbers and $variables, and leaves empty values out', () => {
    const formState = {
      f: { tags: { value: ['a', 'b'] }, urgent: { value: true }, count: { value: 3 }, empty: { value: '' }, none: { value: null }, nothing: { value: [] } },
      $mode: 'fast',
    };
    expect(actionToMessage({ type: 'continue_conversation', humanFriendlyMessage: 'Go', formState })).toBe('Go\ntags: a, b\nurgent: true\ncount: 3\nmode: fast');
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

describe('values that cannot be written as text', () => {
  it('leaves out an invalid date, writes a valid one as ISO text', () => {
    const formState = { f: { when: { value: new Date('2026-03-04T05:06:07Z') }, never: { value: new Date('nope') } } };
    expect(actionToMessage({ type: 'continue_conversation', humanFriendlyMessage: 'Go', formState })).toBe('Go\nwhen: 2026-03-04T05:06:07.000Z');
  });

  it('leaves out an object that cannot be written as JSON, and one JSON writes as nothing', () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    const formState = { f: { loop: { value: circular }, fn: { value: { toJSON: () => undefined } }, ok: { value: { a: 1 } } } };
    expect(actionToMessage({ type: 'continue_conversation', humanFriendlyMessage: 'Go', formState })).toBe('Go\nok: {"a":1}');
  });

  it('reads a form state that is not a record as no values, and a variable that is a record as a value', () => {
    expect(actionToMessage({ type: 'continue_conversation', humanFriendlyMessage: 'Go', formState: 'text' })).toBe('Go');
    expect(actionToMessage({ type: 'continue_conversation', humanFriendlyMessage: 'Go', formState: { $pick: { id: 7 } } })).toBe('Go\npick: {"id":7}');
  });
});

describe('handleGenUiAction without its handlers or when one throws', () => {
  it('does nothing for a message or a link when the handler is missing', () => {
    expect(() => {
      handleGenUiAction({ type: 'continue_conversation', humanFriendlyMessage: 'Yes' }, {});
      handleGenUiAction({ type: 'open_url', params: { url: 'https://example.com' } }, {});
    }).not.toThrow();
  });

  it('does not send a continue_conversation with nothing to say', () => {
    const onSend = vi.fn();
    handleGenUiAction({ type: 'continue_conversation' }, { onSend });
    expect(onSend).not.toHaveBeenCalled();
  });

  it('warns, and does not throw, when a handler throws', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const boom = new Error('send failed');
    expect(() =>
      handleGenUiAction(
        { type: 'continue_conversation', humanFriendlyMessage: 'Yes' },
        {
          onSend: () => {
            throw boom;
          },
        },
      ),
    ).not.toThrow();
    expect(warn).toHaveBeenCalledWith('[genui] action failed', boom);
    warn.mockRestore();
  });
});
