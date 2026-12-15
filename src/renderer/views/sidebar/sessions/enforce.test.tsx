// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// useEnforcedClass: an element gets the class of its data after a draw, whatever other scripts set on it since.
import { render } from '@testing-library/react';
import { expect, test } from 'vitest';
import { useEnforcedClass } from './enforce';

function Box({ className, skip, generation }: Readonly<{ className: string; skip?: boolean; generation?: number }>) {
  const ref = useEnforcedClass<HTMLDivElement>(className, skip, generation);
  return <div data-testid="box" className="drawn" ref={ref} />;
}

function box(el: HTMLElement): HTMLElement {
  const found = el.querySelector<HTMLElement>('[data-testid="box"]');
  if (!found) throw new Error('no box drawn');
  return found;
}

test('a draw puts the class of the data on the element', () => {
  const { container } = render(<Box className="session-item active" />);
  expect(box(container).className).toBe('session-item active');
});

test('without a generation every draw puts it right again', () => {
  const { container, rerender } = render(<Box className="a" />);
  box(container).className = 'changed by hand';
  rerender(<Box className="a" />);
  expect(box(container).className).toBe('a');
});

test('with a generation only a new render of the data puts it right', () => {
  const { container, rerender } = render(<Box className="a" generation={1} />);
  box(container).className = 'changed by hand';
  rerender(<Box className="a" generation={1} />);
  expect(box(container).className).toBe('changed by hand');
  rerender(<Box className="a" generation={2} />);
  expect(box(container).className).toBe('a');
});

test('a row left as it was keeps its class', () => {
  const { container, rerender } = render(<Box className="a" skip generation={1} />);
  expect(box(container).className).toBe('drawn');
  box(container).className = 'typing';
  rerender(<Box className="a" skip generation={2} />);
  expect(box(container).className).toBe('typing');
});

test('an element that already has the class is left alone', () => {
  const { container, rerender } = render(<Box className="drawn" />);
  const before = box(container);
  rerender(<Box className="drawn" />);
  expect(box(container)).toBe(before);
  expect(before.className).toBe('drawn');
});
