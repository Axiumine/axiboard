// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// form-bits.tsx: the page's uncontrolled fields: a checkbox ticked as each draw drew it, and a text field with its text, its
// focus, its spellcheck and its own `blur` event.
import { act, render } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, test, vi } from 'vitest';
import { DrawContext } from './draw';
import { Checkbox, TextField } from './form-bits';

describe('Checkbox', () => {
  test('is ticked as drawn, then as the user left it, until the next draw', () => {
    const { container, rerender } = render(
      <DrawContext.Provider value={1}>
        <Checkbox ticked />
      </DrawContext.Provider>,
    );
    const box = container.querySelector<HTMLInputElement>('input');
    expect(box?.type).toBe('checkbox');
    expect(box?.checked).toBe(true);
    act(() => {
      box?.click();
    });
    expect(box?.checked).toBe(false);
    rerender(
      <DrawContext.Provider value={1}>
        <Checkbox ticked />
      </DrawContext.Provider>,
    );
    expect(box?.checked).toBe(false);
    rerender(
      <DrawContext.Provider value={2}>
        <Checkbox ticked />
      </DrawContext.Provider>,
    );
    expect(box?.checked).toBe(true);
  });

  test('hands its element to a ref, a function or an object', () => {
    const object = createRef<HTMLInputElement>();
    const seen = vi.fn();
    const { container, rerender } = render(<Checkbox ticked={false} ref={object} />);
    expect(object.current).toBe(container.querySelector('input'));
    rerender(<Checkbox ticked={false} ref={seen} />);
    expect(seen).toHaveBeenCalledWith(container.querySelector('input'));
    rerender(<Checkbox ticked={false} />);
  });
});

describe('TextField', () => {
  test('starts with its text, and can be left alone', () => {
    const { container } = render(
      <>
        <TextField text="start" id="a" />
        <TextField id="b" />
      </>,
    );
    expect(container.querySelector<HTMLInputElement>('#a')?.value).toBe('start');
    expect(container.querySelector<HTMLInputElement>('#b')?.value).toBe('');
    expect(container.querySelector<HTMLInputElement>('#a')?.type).toBe('text');
  });

  test('can turn the spellcheck off and take the focus with its text selected', () => {
    const { container } = render(<TextField text="hello" noSpellcheck grab />);
    const input = container.querySelector<HTMLInputElement>('input');
    expect(input?.spellcheck).toBe(false);
    expect(document.activeElement).toBe(input);
    expect(input?.selectionStart).toBe(0);
    expect(input?.selectionEnd).toBe(5);
  });

  test('leaves the spellcheck and the focus alone unless asked', () => {
    const { container } = render(<TextField text="hello" />);
    const input = container.querySelector<HTMLInputElement>('input');
    expect(input?.spellcheck).not.toBe(false);
    expect(document.activeElement).not.toBe(input);
  });

  test('hears the native blur event, with the handler of the latest render', () => {
    const first = vi.fn();
    const second = vi.fn();
    const { container, rerender, unmount } = render(<TextField onBlurNative={first} />);
    const input = container.querySelector<HTMLInputElement>('input');
    rerender(<TextField onBlurNative={second} />);
    act(() => {
      input?.dispatchEvent(new FocusEvent('blur'));
    });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    unmount();
    input?.dispatchEvent(new FocusEvent('blur'));
    expect(second).toHaveBeenCalledTimes(1);
  });

  test('hands its element to a ref, a function or an object', () => {
    const object = createRef<HTMLInputElement>();
    const seen = vi.fn();
    const { container, rerender } = render(<TextField ref={object} />);
    expect(object.current).toBe(container.querySelector('input'));
    rerender(<TextField ref={seen} />);
    expect(seen).toHaveBeenCalledWith(container.querySelector('input'));
  });
});
