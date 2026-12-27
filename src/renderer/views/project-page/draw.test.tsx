// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// draw.tsx: the hooks for what starts afresh at each draw of the page (state, a ref, a field's value or tick), as it did in a new tree.
import { act, render } from '@testing-library/react';
import { useRef } from 'react';
import type { ReactElement } from 'react';
import { describe, expect, test } from 'vitest';
import { DrawContext, useDraw, useDrawField, useDrawRef, useDrawState } from './draw';

function Counter({ init }: Readonly<{ init: number | (() => number) }>): ReactElement {
  const [count, setCount] = useDrawState(init);
  return (
    <div>
      <span id="draw">{useDraw()}</span>
      <span id="count">{count}</span>
      <button
        id="inc"
        type="button"
        onClick={() => {
          setCount((value) => value + 1);
        }}
      />
      <button
        id="set"
        type="button"
        onClick={() => {
          setCount(40);
        }}
      />
    </div>
  );
}

function Remember({ made }: Readonly<{ made: string[] }>): ReactElement {
  const ref = useDrawRef({ mark: 'fresh' });
  made.push(ref.current.mark);
  ref.current.mark = 'used';
  return <span />;
}

function Field({ kind, value, attach = true }: Readonly<{ kind: 'value' | 'checked'; value: string | boolean; attach?: boolean }>): ReactElement {
  const ref = useRef<HTMLInputElement | null>(null);
  useDrawField<'value' | 'checked'>(ref, kind, value);
  return attach ? <input id="field" type={kind === 'checked' ? 'checkbox' : 'text'} ref={ref} /> : <span />;
}

const within = (draw: number, child: ReactElement): ReactElement => <DrawContext.Provider value={draw}>{child}</DrawContext.Provider>;
const text = (container: HTMLElement, id: string): string => container.querySelector(`#${id}`)?.textContent ?? '';
const click = (container: HTMLElement, id: string): void => {
  act(() => {
    container.querySelector<HTMLElement>(`#${id}`)?.click();
  });
};

describe('useDraw', () => {
  test('is 0 outside a provider and the number of the draw inside one', () => {
    const outside = render(<Counter init={1} />);
    expect(text(outside.container, 'draw')).toBe('0');
    const inside = render(within(7, <Counter init={1} />));
    expect(text(inside.container, 'draw')).toBe('7');
  });
});

describe('useDrawState', () => {
  test('starts from a value or from a function, and keeps the user changes within a draw', () => {
    const { container, rerender } = render(within(1, <Counter init={() => 5} />));
    expect(text(container, 'count')).toBe('5');
    click(container, 'inc');
    click(container, 'inc');
    expect(text(container, 'count')).toBe('7');
    rerender(within(1, <Counter init={() => 5} />));
    expect(text(container, 'count')).toBe('7');
    click(container, 'set');
    expect(text(container, 'count')).toBe('40');
  });

  test('starts again from its first value at the next draw', () => {
    const { container, rerender } = render(within(1, <Counter init={3} />));
    click(container, 'inc');
    expect(text(container, 'count')).toBe('4');
    rerender(within(2, <Counter init={3} />));
    expect(text(container, 'count')).toBe('3');
    click(container, 'inc');
    expect(text(container, 'count')).toBe('4');
  });
});

describe('useDrawRef', () => {
  test('holds what was put in it within a draw, and the first value again at the next', () => {
    const made: string[] = [];
    const { rerender } = render(within(1, <Remember made={made} />));
    rerender(within(1, <Remember made={made} />));
    rerender(within(2, <Remember made={made} />));
    expect(made).toEqual(['fresh', 'used', 'fresh']);
  });
});

describe('useDrawField', () => {
  test('puts the value in the field at each draw, over what the user typed', () => {
    const { container, rerender } = render(within(1, <Field kind="value" value="saved" />));
    const field = container.querySelector<HTMLInputElement>('#field');
    expect(field?.value).toBe('saved');
    if (field) field.value = 'typed';
    rerender(within(1, <Field kind="value" value="saved" />));
    expect(field?.value).toBe('typed');
    rerender(within(2, <Field kind="value" value="saved" />));
    expect(field?.value).toBe('saved');
  });

  test('puts the tick of a checkbox, and leaves a field that already has the value alone', () => {
    const { container, rerender } = render(within(1, <Field kind="checked" value />));
    const field = container.querySelector<HTMLInputElement>('#field');
    expect(field?.checked).toBe(true);
    rerender(within(2, <Field kind="checked" value />));
    expect(field?.checked).toBe(true);
    rerender(within(3, <Field kind="checked" value={false} />));
    expect(field?.checked).toBe(false);
  });

  test('a field that is not on the page is left alone', () => {
    const { container } = render(within(1, <Field kind="value" value="saved" attach={false} />));
    expect(container.querySelector('#field')).toBeNull();
  });
});
