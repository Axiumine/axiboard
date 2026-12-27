// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A row of the list dragged among its group's (useOrderRow in order-row.ts): what the pointer over a row marks, how the marks
// go away, and what a drop asks for.
import { act, createEvent, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { currentOrderDrag, setCurrentOrderDrag } from './order-drag';
import { clearOrderRowMarks, resetOrderRowMarks, useOrderRow } from './order-row';
import { partly } from '../../../../testing/stand-in';

const onOrder = vi.fn<(ids: string[], group: string) => void>();

function Row({ group, id }: Readonly<{ group: string | null; id: string }>) {
  const order = useOrderRow(group, id, onOrder);
  return (
    <div data-testid={id} className={order.marks} {...order.props}>
      <span data-testid={`${id}-inner`} />
    </div>
  );
}

function Rows({ group = 'starred' }: Readonly<{ group?: string | null }>) {
  return (
    <>
      {['a', 'b', 'c'].map((id) => (
        <Row key={id} group={group} id={id} />
      ))}
    </>
  );
}

/** A drag event with a data transfer and a pointer height; the rows are 20 px high (0 to 20). */
function drag(type: 'dragStart' | 'dragEnd' | 'dragOver' | 'dragLeave' | 'drop', target: Element, options: { clientY?: number; related?: Element | null } = {}): Event {
  const transfer = { setData: vi.fn(), effectAllowed: '', dropEffect: '' };
  const event = createEvent[type](target, { dataTransfer: transfer });
  Object.defineProperty(event, 'clientY', { value: options.clientY ?? 0 });
  Object.defineProperty(event, 'relatedTarget', { value: options.related ?? null });
  act(() => {
    fireEvent(target, event);
  });
  return event;
}

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(partly<DOMRect>({ top: 0, height: 20 }));
  setCurrentOrderDrag(null);
});

afterEach(() => {
  act(() => {
    resetOrderRowMarks(() => true);
  });
  vi.restoreAllMocks();
  onOrder.mockClear();
});

describe('a row of a group', () => {
  test('it is draggable and says which group and id it is', () => {
    const { getByTestId } = render(<Rows />);
    const row = getByTestId('a');
    expect(row.getAttribute('draggable')).toBe('true');
    expect(row.getAttribute('data-order-group')).toBe('starred');
    expect(row.getAttribute('data-order-id')).toBe('a');
  });

  test('a row with no group has no marks and no handlers', () => {
    const { getByTestId } = render(<Row group={null} id="a" />);
    expect(getByTestId('a').getAttribute('draggable')).toBeNull();
    expect(getByTestId('a').className).toBe('');
  });

  test('dragging marks the row, and the end of the drag takes the mark off', () => {
    const { getByTestId } = render(<Rows />);
    const start = drag('dragStart', getByTestId('a'));
    expect(start.defaultPrevented).toBe(false);
    expect(currentOrderDrag()).toEqual({ group: 'starred', id: 'a' });
    expect(getByTestId('a').className).toBe('is-dragging');
    drag('dragEnd', getByTestId('a'));
    expect(currentOrderDrag()).toBeNull();
    expect(getByTestId('a').className).toBe('');
  });

  test("the end of another row's drag leaves the first one's mark alone", () => {
    const { getByTestId } = render(<Rows />);
    drag('dragStart', getByTestId('a'));
    drag('dragEnd', getByTestId('b'));
    expect(getByTestId('a').className).toBe('is-dragging');
  });

  test('over another row of the group the half under the pointer is marked; over the same half again nothing changes', () => {
    const { getByTestId } = render(<Rows />);
    drag('dragStart', getByTestId('a'));
    const over = drag('dragOver', getByTestId('b'), { clientY: 4 });
    expect(over.defaultPrevented).toBe(true);
    expect(getByTestId('b').className).toBe('drop-before');
    drag('dragOver', getByTestId('b'), { clientY: 6 });
    expect(getByTestId('b').className).toBe('drop-before');
    drag('dragOver', getByTestId('b'), { clientY: 16 });
    expect(getByTestId('b').className).toBe('drop-after');
    drag('dragOver', getByTestId('c'), { clientY: 4 });
    expect(getByTestId('b').className).toBe('');
    expect(getByTestId('c').className).toBe('drop-before');
  });

  test('a row of another group takes nothing', () => {
    const { getByTestId } = render(
      <>
        <Row group="starred" id="a" />
        <Row group="pinned:p1" id="x" />
      </>,
    );
    drag('dragStart', getByTestId('a'));
    const over = drag('dragOver', getByTestId('x'), { clientY: 4 });
    expect(over.defaultPrevented).toBe(false);
    drag('drop', getByTestId('x'));
    expect(onOrder).not.toHaveBeenCalled();
    setCurrentOrderDrag(null);
    expect(drag('dragOver', getByTestId('a')).defaultPrevented).toBe(false);
  });

  test('leaving for a child of the row keeps the mark, leaving the row takes it off', () => {
    const { getByTestId } = render(<Rows />);
    drag('dragStart', getByTestId('a'));
    drag('dragOver', getByTestId('b'), { clientY: 4 });
    drag('dragLeave', getByTestId('b'), { related: getByTestId('b-inner') });
    expect(getByTestId('b').className).toBe('drop-before');
    drag('dragLeave', getByTestId('c'), { related: null });
    expect(getByTestId('b').className).toBe('drop-before');
    drag('dragLeave', getByTestId('b'), { related: null });
    expect(getByTestId('b').className).toBe('');
  });

  test("a drop gives the group's ids in their new order, from the rows on screen", () => {
    const { getByTestId } = render(<Rows />);
    drag('dragStart', getByTestId('a'));
    const dropped = drag('drop', getByTestId('c'), { clientY: 16 });
    expect(dropped.defaultPrevented).toBe(true);
    expect(onOrder).toHaveBeenLastCalledWith(['b', 'c', 'a'], 'starred');
    drag('dragStart', getByTestId('c'));
    drag('drop', getByTestId('a'), { clientY: 4 });
    expect(onOrder).toHaveBeenLastCalledWith(['c', 'a', 'b'], 'starred');
  });

  test('a drop on the dragged row changes nothing', () => {
    const { getByTestId } = render(<Rows />);
    drag('dragStart', getByTestId('a'));
    drag('drop', getByTestId('a'), { clientY: 4 });
    expect(onOrder).not.toHaveBeenCalled();
  });
});

describe("the marks outside the rows' own handlers", () => {
  test('clearOrderRowMarks takes the mark off, but not off the row it is told to keep', () => {
    const { getByTestId } = render(<Rows />);
    clearOrderRowMarks();
    drag('dragStart', getByTestId('a'));
    drag('dragOver', getByTestId('b'), { clientY: 4 });
    act(() => {
      clearOrderRowMarks(getByTestId('b'));
    });
    expect(getByTestId('b').className).toBe('drop-before');
    act(() => {
      clearOrderRowMarks(getByTestId('c'));
    });
    expect(getByTestId('b').className).toBe('');
    drag('dragOver', getByTestId('b'), { clientY: 4 });
    act(() => {
      clearOrderRowMarks(null);
    });
    expect(getByTestId('b').className).toBe('');
  });

  test('a render that draws a group again takes its drag and its mark off the rows', () => {
    const { getByTestId } = render(<Rows />);
    drag('dragStart', getByTestId('a'));
    drag('dragOver', getByTestId('b'), { clientY: 4 });
    act(() => {
      resetOrderRowMarks((group) => group === 'pinned:p1');
    });
    expect(getByTestId('a').className).toBe('is-dragging');
    expect(getByTestId('b').className).toBe('drop-before');
    act(() => {
      resetOrderRowMarks((group) => group === 'starred');
    });
    expect(getByTestId('a').className).toBe('');
    expect(getByTestId('b').className).toBe('');
    act(() => {
      resetOrderRowMarks(() => true);
    });
  });
});
