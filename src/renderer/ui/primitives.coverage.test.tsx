// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Popover, Tooltip, Icon and Splitter where primitives.test.tsx stops: Escape on a popover, anchored tooltips, windows with no
// view, icons of every kind of markup, and a drag that ends twice.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { need } from '../../../testing/need-value';
import { Icon, svgElements } from './Icon';
import { Popover } from './Popover';
import { Splitter } from './Splitter';
import { Tooltip } from './Tooltip';

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '';
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(globalThis, 'sidebarBridge');
  vi.useRealTimers();
});

describe('Popover', () => {
  const mount = (props: { closeOnEscape?: boolean; onClose?: () => void } = {}) => {
    const anchor = document.createElement('button');
    document.body.appendChild(anchor);
    const onClose = props.onClose ?? vi.fn();
    const view = render(
      <Popover anchor={anchor} className="demo-popover" onClose={onClose} closeOnEscape={props.closeOnEscape ?? false}>
        <span>inside</span>
      </Popover>,
    );
    act(() => {
      vi.advanceTimersByTime(1);
    });
    return { anchor, onClose, view };
  };

  test('Escape closes it only when asked to', () => {
    const closed = mount({ closeOnEscape: true });
    fireEvent.keyDown(document, { key: 'Enter' });
    expect(closed.onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(closed.onClose).toHaveBeenCalledTimes(1);
    cleanup();
    const kept = mount();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(kept.onClose).not.toHaveBeenCalled();
  });

  test('a mousedown inside it or on its anchor does not close it, one elsewhere does', () => {
    const { anchor, onClose } = mount();
    fireEvent.mouseDown(screen.getByText('inside'));
    fireEvent.mouseDown(anchor);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.mouseDown(document.body);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test("is placed in the window the user is in, by this page's window when that document has no view", () => {
    const doc = document.implementation.createHTMLDocument('sidebar');
    Reflect.set(globalThis, 'sidebarBridge', { activeWindow: () => ({ document: doc }) });
    mount();
    const popover = need(doc.body.querySelector<HTMLElement>('.demo-popover'), 'popover');
    expect(popover.style.top).toMatch(/px$/);
    expect(popover.style.left).toMatch(/px$/);
  });
});

describe('Tooltip', () => {
  test('under an anchor, centred and kept inside the window', () => {
    const anchor = document.createElement('button');
    document.body.appendChild(anchor);
    anchor.getBoundingClientRect = () => ({ left: 100, top: 10, right: 140, bottom: 30, width: 40, height: 20, x: 100, y: 10, toJSON: () => ({}) });
    render(
      <Tooltip className="sidebar-tip" at={{ anchor }} id="tip">
        text
      </Tooltip>,
    );
    const tip = screen.getByRole('tooltip');
    expect(tip.id).toBe('tip');
    expect(tip.style.top).toBe('36px');
    expect(tip.style.left).toBe('120px');
  });

  test('at a pointer, from the origin, where the pointer says', () => {
    render(
      <Tooltip className="xterm-hover" at={{ pointer: { clientX: 30, clientY: 40 } }}>
        link
      </Tooltip>,
    );
    const tip = screen.getByRole('tooltip');
    expect(tip.style.left).toBe('42px');
    expect(tip.style.top).toBe('60px');
  });

  test("an anchor whose document has no view is placed by the tooltip's own window", () => {
    const doc = document.implementation.createHTMLDocument('other');
    const anchor = doc.createElement('button');
    doc.body.appendChild(anchor);
    render(
      <Tooltip className="sidebar-tip" at={{ anchor }}>
        text
      </Tooltip>,
    );
    expect(screen.getByRole('tooltip').style.top).toBe('6px');
  });

  test("a tooltip drawn in a document with no view is placed by this page's window", () => {
    const doc = document.implementation.createHTMLDocument('other');
    const host = doc.createElement('div');
    doc.body.appendChild(host);
    render(
      <Tooltip className="xterm-hover" at={{ pointer: { clientX: 5, clientY: 5 } }}>
        x
      </Tooltip>,
      { container: host },
    );
    expect(need(host.querySelector<HTMLElement>('[role="tooltip"]'), 'tooltip').style.left).toBe('17px');
  });
});

describe('Icon', () => {
  test('draws markup with data-, aria- and camelCased attributes, text and no comments', () => {
    const nodes = svgElements('<svg class="a" data-x="1" aria-hidden="true" stroke-width="2"><!-- gone -->words<path d="M0 0"/></svg>');
    const { container } = render(<>{nodes}</>);
    const svg = need(container.querySelector('svg'), 'svg');
    expect(svg.getAttribute('class')).toBe('a');
    expect(svg.getAttribute('data-x')).toBe('1');
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.getAttribute('stroke-width')).toBe('2');
    expect(svg.textContent).toBe('words');
    expect(svg.innerHTML).not.toContain('gone');
    expect(svgElements('<svg class="a" data-x="1" aria-hidden="true" stroke-width="2"><!-- gone -->words<path d="M0 0"/></svg>')).toBe(nodes);
  });

  test('draws a named icon with its default size, with a size, and with a size and a class', () => {
    const { container } = render(
      <>
        <Icon name="terminal" />
        <Icon name="terminal" size={20} />
        <Icon name="terminal" size={22} className="big" />
        <Icon name="terminal" className="solo" />
      </>,
    );
    const svgs = [...container.querySelectorAll('svg')];
    expect(svgs.map((svg) => svg.getAttribute('width'))).toEqual(['14', '20', '22', '14']);
    expect(svgs.map((svg) => svg.getAttribute('class'))).toEqual(['', '', 'big', 'solo']);
  });

  test('draws nothing for an empty string', () => {
    const { container } = render(<Icon svg="" />);
    expect(container.innerHTML).toBe('');
  });
});

describe('Splitter', () => {
  function setup() {
    const sizes: number[] = [];
    const ends: number[] = [];
    const view = render(<Splitter className="handle" min={100} startSize={() => 300} onResize={(size) => sizes.push(size)} onResizeEnd={(size) => ends.push(size)} />);
    const handle = need(view.container.querySelector<HTMLElement>('.handle'), 'handle');
    return { sizes, ends, handle, view };
  }

  test('a drag grows the panel as the pointer goes left, and ends once', () => {
    const { sizes, ends, handle } = setup();
    fireEvent.mouseDown(handle, { clientX: 500 });
    expect(handle).toHaveClass('dragging');
    expect(document.body.style.cursor).toBe('col-resize');
    fireEvent.mouseMove(document, { clientX: 450 });
    fireEvent.mouseMove(document, { clientX: 900 });
    fireEvent.mouseUp(document);
    expect(sizes).toEqual([350, 100]);
    expect(ends).toEqual([100]);
    expect(handle).not.toHaveClass('dragging');
    expect(document.body.style.cursor).toBe('');
  });

  test('a move or a second release after the drag has ended does nothing', () => {
    const { sizes, ends } = setup();
    fireEvent.mouseDown(need(document.querySelector('.handle'), 'handle'), { clientX: 500 });
    // Both events arrive before React has drawn the end of the drag: the listeners are still on the document.
    document.dispatchEvent(new MouseEvent('mouseup'));
    document.dispatchEvent(new MouseEvent('mousemove', { clientX: 400 }));
    document.dispatchEvent(new MouseEvent('mouseup'));
    act(() => {});
    expect(sizes).toEqual([]);
    expect(ends).toEqual([300]);
  });

  test("a handle whose document is gone takes the page's own for the cursor and the listeners", () => {
    const { sizes, handle } = setup();
    Object.defineProperty(handle, 'ownerDocument', { value: null });
    act(() => {
      handle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 500 }));
    });
    expect(document.body.style.cursor).toBe('col-resize');
    fireEvent.mouseMove(document, { clientX: 480 });
    fireEvent.mouseUp(document);
    expect(sizes).toEqual([320]);
    expect(document.body.style.userSelect).toBe('');
  });

  test('without a release callback a drag still ends, and the other edge grows as the pointer goes right', () => {
    const sizes: number[] = [];
    const view = render(<Splitter className="handle" min={10} edge="start" startSize={() => 50} onResize={(size) => sizes.push(size)} />);
    fireEvent.mouseDown(need(view.container.querySelector('.handle'), 'handle'), { clientX: 10 });
    fireEvent.mouseMove(document, { clientX: 30 });
    fireEvent.mouseUp(document);
    expect(sizes).toEqual([70]);
  });
});
