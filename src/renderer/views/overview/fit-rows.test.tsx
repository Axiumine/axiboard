// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Run: npx vitest run src/renderer/views/overview/fit-rows.test.tsx
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { cellsOf, fittedCells } from './cells';
import { useFitRows } from './use-fit-rows';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const laid = cellsOf(
  [
    { id: 'a', x: 0, y: 0, w: 4, h: 8 },
    { id: 'b', x: 0, y: 8, w: 4, h: 4 },
  ],
  'grid',
);
const rowsStyle = (cells: readonly (typeof laid)[number][]) => cells.map((cell) => cell.style.gridRow);

test('a card that fills less of its place brings the ones under it up', () => {
  // Fine rows of 4 px: 8 rows of the layout are 80 of them, and a card 108 px tall takes 30.
  expect(rowsStyle(fittedCells(laid, new Map([['a', 30]])))).toEqual(['1 / span 30', '31 / span 40']);
  expect(fittedCells(laid, new Map())).toBe(laid);
});

test('in two columns it spans fewer rows, and in one nothing changes', () => {
  const items = [{ id: 'a', x: 0, y: 0, w: 4, h: 8 }];
  expect(rowsStyle(fittedCells(cellsOf(items, 'two'), new Map([['a', 30]])))).toEqual(['span 30']);
  const one = cellsOf(items, 'one');
  expect(fittedCells(one, new Map([['a', 30]]))).toEqual(one);
});

test('the rows are those of the height each card has, once it has one', () => {
  let tell = () => {};
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(heard: () => void) {
        tell = heard;
      }
      observe() {}
      disconnect() {}
    },
  );
  let seen: ReadonlyMap<string, number> = new Map();
  function Grid() {
    const { grid, rows } = useFitRows();
    seen = rows;
    return (
      <div ref={grid}>
        <section data-widget="a" />
        <section data-widget="b" />
      </div>
    );
  }
  const { container } = render(<Grid />);
  Object.defineProperty(container.querySelector('[data-widget="a"]'), 'offsetHeight', { value: 100 });
  act(() => tell());
  // 100 px and the 12 under it.
  expect([...seen]).toEqual([['a', 28]]);
});
