// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The find bar's keys on macOS and off it, the keys it leaves alone, and its buttons that keep the focus in the field.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { FindController, FindState } from './find-controller';
import { FindWidget } from './FindWidget';
import { first } from '../../../../testing/must';

type Call = [string, ...unknown[]];

/** A controller that records what the bar tells it, with a state the test sets. */
function recordingController(patch: Partial<FindState> = {}) {
  const calls: Call[] = [];
  const state: FindState = {
    shown: true,
    query: 'abc',
    options: { matchCase: false, wholeWord: false, isRegex: false },
    status: { total: 3, active: 0 },
    error: '',
    focusToken: 0,
    ...patch,
  };
  const note =
    (name: string) =>
    (...args: unknown[]) => {
      calls.push([name, ...args]);
    };
  const controller: FindController = {
    getState: () => state,
    subscribe: () => () => {},
    open: note('open'),
    close: note('close'),
    isOpen: () => state.shown,
    focus: note('focus'),
    setQuery: note('setQuery'),
    toggle: note('toggle'),
    step: note('step'),
    refresh: note('refresh'),
    browseHistory: note('browseHistory'),
    dispose: note('dispose'),
  };
  return { controller, calls };
}

const field = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Find' });
const bar = () => first(document, '.find-widget');

function setPlatform(platform: string): void {
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform);
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('on macOS', () => {
  beforeEach(() => setPlatform('MacIntel'));

  test('the titles carry the Mac shortcuts', () => {
    render(<FindWidget controller={recordingController().controller} />);
    expect(screen.getByRole('button', { name: 'Match Case' })).toHaveAttribute('title', 'Match Case (⌥⌘C)');
    expect(screen.getByRole('button', { name: 'Previous Match' }).title).toContain('⇧⌘G');
    expect(screen.getByRole('button', { name: 'Next Match' }).title).toContain('⌘G');
  });

  test('Option+Cmd+C, W and R toggle the options', () => {
    const { controller, calls } = recordingController();
    render(<FindWidget controller={controller} />);
    for (const code of ['KeyC', 'KeyW', 'KeyR']) fireEvent.keyDown(field(), { key: code, code, altKey: true, metaKey: true });
    expect(calls).toEqual([
      ['toggle', 'matchCase'],
      ['toggle', 'wholeWord'],
      ['toggle', 'isRegex'],
    ]);
    // Alt alone is not the Mac's chord, and Ctrl in it spoils it.
    fireEvent.keyDown(field(), { key: 'c', code: 'KeyC', altKey: true });
    fireEvent.keyDown(field(), { key: 'c', code: 'KeyC', altKey: true, metaKey: true, ctrlKey: true });
    expect(calls).toHaveLength(3);
  });

  test('Cmd+G and Shift+Cmd+G step forward and back; Ctrl or Alt with them do not', () => {
    const { controller, calls } = recordingController();
    render(<FindWidget controller={controller} />);
    fireEvent.keyDown(field(), { key: 'g', code: 'KeyG', metaKey: true });
    fireEvent.keyDown(field(), { key: 'g', code: 'KeyG', metaKey: true, shiftKey: true });
    expect(calls).toEqual([
      ['step', 1],
      ['step', -1],
    ]);
    fireEvent.keyDown(field(), { key: 'g', code: 'KeyG', metaKey: true, ctrlKey: true });
    fireEvent.keyDown(field(), { key: 'g', code: 'KeyG', metaKey: true, altKey: true });
    expect(calls).toHaveLength(2);
  });

  test('Cmd+F puts the focus back in the field; Ctrl+F does not', () => {
    const { controller, calls } = recordingController();
    render(<FindWidget controller={controller} />);
    fireEvent.keyDown(field(), { key: 'f', metaKey: true });
    fireEvent.keyDown(field(), { key: 'F', metaKey: true });
    expect(calls).toEqual([['focus'], ['focus']]);
    fireEvent.keyDown(field(), { key: 'f', ctrlKey: true });
    expect(calls).toHaveLength(2);
  });
});

describe('off macOS', () => {
  beforeEach(() => setPlatform('Linux x86_64'));

  test('Ctrl+F focuses the field, and Ctrl+Alt+F or Ctrl+Shift+F do not', () => {
    const { controller, calls } = recordingController();
    render(<FindWidget controller={controller} />);
    fireEvent.keyDown(field(), { key: 'f', ctrlKey: true });
    fireEvent.keyDown(field(), { key: 'f', ctrlKey: true, altKey: true });
    fireEvent.keyDown(field(), { key: 'f', ctrlKey: true, shiftKey: true });
    expect(calls).toEqual([['focus']]);
  });

  test('F3 and Shift+F3 step; Cmd+G is not a find key here', () => {
    const { controller, calls } = recordingController();
    render(<FindWidget controller={controller} />);
    fireEvent.keyDown(field(), { key: 'F3' });
    fireEvent.keyDown(field(), { key: 'F3', shiftKey: true });
    fireEvent.keyDown(field(), { key: 'g', code: 'KeyG', metaKey: true });
    expect(calls).toEqual([
      ['step', 1],
      ['step', -1],
    ]);
  });

  test("Alt with Ctrl or Cmd is not the options' chord", () => {
    const { controller, calls } = recordingController();
    render(<FindWidget controller={controller} />);
    fireEvent.keyDown(field(), { key: 'c', code: 'KeyC', altKey: true, ctrlKey: true });
    fireEvent.keyDown(field(), { key: 'c', code: 'KeyC', altKey: true, metaKey: true });
    expect(calls).toEqual([]);
  });

  test('the Up and Down arrows browse the history in the field only, and not with a modifier', () => {
    const { controller, calls } = recordingController();
    render(<FindWidget controller={controller} />);
    fireEvent.keyDown(field(), { key: 'ArrowUp' });
    fireEvent.keyDown(field(), { key: 'ArrowDown' });
    expect(calls).toEqual([
      ['browseHistory', -1],
      ['browseHistory', 1],
    ]);
    for (const modifier of ['shiftKey', 'altKey', 'metaKey', 'ctrlKey']) {
      fireEvent.keyDown(field(), { key: 'ArrowUp', [modifier]: true });
      fireEvent.keyDown(field(), { key: 'ArrowDown', [modifier]: true });
    }
    fireEvent.keyDown(screen.getByRole('button', { name: 'Close' }), { key: 'ArrowUp' });
    fireEvent.keyDown(screen.getByRole('button', { name: 'Close' }), { key: 'ArrowDown' });
    expect(calls).toHaveLength(2);
  });

  test('Enter steps from the field, and not from a button or with a modifier', () => {
    const { controller, calls } = recordingController();
    render(<FindWidget controller={controller} />);
    fireEvent.keyDown(field(), { key: 'Enter' });
    fireEvent.keyDown(field(), { key: 'Enter', shiftKey: true });
    fireEvent.keyDown(field(), { key: 'Enter', ctrlKey: true });
    fireEvent.keyDown(field(), { key: 'Enter', altKey: true });
    fireEvent.keyDown(field(), { key: 'Enter', metaKey: true });
    fireEvent.keyDown(screen.getByRole('button', { name: 'Close' }), { key: 'Enter' });
    expect(calls).toEqual([
      ['step', 1],
      ['step', -1],
    ]);
  });

  test('a key the bar does not know goes on to the page untouched', () => {
    const { controller, calls } = recordingController();
    render(<FindWidget controller={controller} />);
    const known = fireEvent.keyDown(field(), { key: 'F3' });
    const unknown = fireEvent.keyDown(field(), { key: 'a' });
    expect(known).toBe(false);
    expect(unknown).toBe(true);
    expect(calls).toEqual([['step', 1]]);
  });
});

describe('the bar', () => {
  test('the close button closes the bar', () => {
    const { controller, calls } = recordingController();
    render(<FindWidget controller={controller} />);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(calls).toEqual([['close']]);
  });

  test('the option and step buttons keep the focus in the field when pressed', () => {
    const { controller } = recordingController();
    render(<FindWidget controller={controller} className="in-chat" />);
    expect(bar()).toHaveClass('in-chat');
    for (const name of ['Match Case', 'Match Whole Word', 'Use Regular Expression', 'Previous Match', 'Next Match']) {
      const pressed = fireEvent.mouseDown(screen.getByRole('button', { name }));
      expect(pressed).toBe(false);
    }
  });

  test('a hidden bar is not displayed, and takes no focus', () => {
    const { controller } = recordingController({ shown: false, focusToken: 4 });
    render(<FindWidget controller={controller} />);
    expect(bar()).toHaveStyle({ display: 'none' });
    expect(document.activeElement).not.toBe(document.querySelector('input'));
  });

  test('a shown bar takes the focus and selects its text when the token moves', () => {
    const { controller } = recordingController({ focusToken: 1 });
    act(() => {
      render(<FindWidget controller={controller} />);
    });
    expect(document.activeElement).toBe(field());
    expect(field().selectionEnd).toBe(3);
  });

  test("without a navigator the bar is not the Mac's", () => {
    vi.stubGlobal('navigator', undefined);
    try {
      render(<FindWidget controller={recordingController().controller} />);
      expect(screen.getByRole('button', { name: 'Match Case' }).title).toContain('Alt+C');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
