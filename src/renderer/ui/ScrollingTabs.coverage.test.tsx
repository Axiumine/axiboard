// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scrolling tab bars, imperative and in React: the fades, keeping the open tab in sight, the wheel, the arrows, and the
// observers that follow the bar's size.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { need } from '../../../testing/need-value';
import { ScrollingTabs } from './ScrollingTabs';
import { addScrollArrows, bindScrollingTabs, revealActiveTab, scrollByArrow, syncScrollFades, wheelSideways } from './scrolling-tabs';
import { reactHandler } from '../../../testing/must';

type Metrics = { scrollWidth?: number; clientWidth?: number; scrollLeft?: number };

/** A bar of the given scroll size; its scrollLeft is a plain value, as in a browser. */
function bar(metrics: Metrics = {}): HTMLElement {
  const el = document.createElement('div');
  Object.defineProperty(el, 'scrollWidth', { value: metrics.scrollWidth ?? 0, configurable: true });
  Object.defineProperty(el, 'clientWidth', { value: metrics.clientWidth ?? 0, configurable: true });
  el.scrollLeft = metrics.scrollLeft ?? 0;
  return el;
}

const rect = (left: number, right: number) => ({ left, right, top: 0, bottom: 10, width: right - left, height: 10, x: left, y: 0, toJSON: () => ({}) });
const placeAt = (el: Element, left: number, right: number) => {
  el.getBoundingClientRect = () => rect(left, right);
};

class FakeObserver {
  static readonly all: FakeObserver[] = [];
  observed: Element[] = [];
  disconnected = false;
  callback: () => void;
  constructor(callback: () => void) {
    this.callback = callback;
    FakeObserver.all.push(this);
  }
  observe(el: Element) {
    this.observed.push(el);
  }
  disconnect() {
    this.disconnected = true;
  }
}

beforeEach(() => {
  FakeObserver.all.length = 0;
  document.body.innerHTML = '';
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('syncScrollFades', () => {
  test('shows the fade at the side that has more', () => {
    const tabs = bar({ scrollWidth: 500, clientWidth: 100, scrollLeft: 0 });
    syncScrollFades(tabs);
    expect([tabs.classList.contains('more-left'), tabs.classList.contains('more-right')]).toEqual([false, true]);
    tabs.scrollLeft = 200;
    syncScrollFades(tabs);
    expect([tabs.classList.contains('more-left'), tabs.classList.contains('more-right')]).toEqual([true, true]);
    tabs.scrollLeft = 400;
    syncScrollFades(tabs);
    expect([tabs.classList.contains('more-left'), tabs.classList.contains('more-right')]).toEqual([true, false]);
  });
});

describe('revealActiveTab', () => {
  function tabsWith(active: { left: number; right: number }, grouped = false) {
    const tabs = bar({ scrollLeft: 100 });
    placeAt(tabs, 0, 300);
    const group = document.createElement('div');
    group.className = grouped ? 'ws-tab-group' : '';
    const tab = document.createElement('span');
    tab.className = 'active';
    group.appendChild(tab);
    tabs.appendChild(group);
    placeAt(grouped ? group : tab, active.left, active.right);
    return tabs;
  }

  test('does nothing when no tab is open, or the open one is in sight', () => {
    const tabs = bar({ scrollLeft: 50 });
    revealActiveTab(tabs, '.active');
    expect(tabs.scrollLeft).toBe(50);
    const inSight = tabsWith({ left: 10, right: 100 });
    revealActiveTab(inSight, '.active');
    expect(inSight.scrollLeft).toBe(100);
  });

  test('scrolls left, clear of the fade, to a tab that starts before the bar', () => {
    const tabs = tabsWith({ left: -40, right: 20 });
    revealActiveTab(tabs, '.active');
    expect(tabs.scrollLeft).toBe(100 - 40 - 28);
  });

  test("scrolls right to a tab that ends after the bar, and follows the tab's group when it has one", () => {
    const tabs = tabsWith({ left: 250, right: 340 }, true);
    revealActiveTab(tabs, '.active');
    expect(tabs.scrollLeft).toBe(100 + 40 + 28);
  });
});

describe('wheelSideways', () => {
  const wheel = (deltaX: number, deltaY: number) => new WheelEvent('wheel', { deltaX, deltaY, cancelable: true });

  test('turns an up and down wheel into a sideways scroll', () => {
    const tabs = bar({ scrollWidth: 500, clientWidth: 100, scrollLeft: 10 });
    const e = wheel(0, 30);
    wheelSideways(tabs, e);
    expect(e.defaultPrevented).toBe(true);
    expect(tabs.scrollLeft).toBe(40);
  });

  test('leaves a bar with nothing to scroll, and a sideways swipe, as they are', () => {
    const fits = bar({ scrollWidth: 100, clientWidth: 100 });
    const a = wheel(0, 30);
    wheelSideways(fits, a);
    expect(a.defaultPrevented).toBe(false);
    const wide = bar({ scrollWidth: 500, clientWidth: 100 });
    const b = wheel(30, 30);
    wheelSideways(wide, b);
    expect(b.defaultPrevented).toBe(false);
    expect(wide.scrollLeft).toBe(0);
  });
});

describe('scrollByArrow', () => {
  function withScrollBy(width: number) {
    const tabs = bar({ clientWidth: width });
    const calls: unknown[] = [];
    Object.defineProperty(tabs, 'scrollBy', {
      value: (options: ScrollToOptions) => {
        calls.push(options);
      },
    });
    return { tabs, calls };
  }

  test("moves 60% of the bar's width, smoothly", () => {
    const { tabs, calls } = withScrollBy(200);
    scrollByArrow(tabs, -1);
    expect(calls).toEqual([{ left: -120, behavior: 'smooth' }]);
  });

  test('moves at once for a user who asked for less motion', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') }));
    const { tabs, calls } = withScrollBy(100);
    scrollByArrow(tabs, 1);
    expect(calls).toEqual([{ left: 60, behavior: 'auto' }]);
  });
});

describe('addScrollArrows and bindScrollingTabs', () => {
  function barInPage() {
    const parent = document.createElement('div');
    const tabs = bar({ scrollWidth: 500, clientWidth: 100 });
    tabs.appendChild(document.createElement('span'));
    parent.appendChild(tabs);
    document.body.appendChild(parent);
    return { parent, tabs };
  }

  test('puts the bar in a box with an arrow at each end, once', () => {
    const { parent, tabs } = barInPage();
    const calls: unknown[] = [];
    Object.defineProperty(tabs, 'scrollBy', {
      value: (options: ScrollToOptions) => {
        calls.push(options);
      },
    });
    addScrollArrows(tabs);
    addScrollArrows(tabs);
    const box = need(parent.querySelector('.tabs-scroll'), 'box');
    expect(box.querySelectorAll('.tabs-arrow')).toHaveLength(2);
    expect(parent.querySelectorAll('.tabs-scroll')).toHaveLength(1);
    need(box.querySelector<HTMLElement>('.tabs-arrow--right'), 'right').click();
    need(box.querySelector<HTMLElement>('.tabs-arrow--left'), 'left').click();
    expect(calls).toEqual([
      { left: 60, behavior: 'smooth' },
      { left: -60, behavior: 'smooth' },
    ]);
  });

  test('binding a bar starts it where it was, reveals the open tab, and follows its scroll, wheel and size', () => {
    vi.stubGlobal('ResizeObserver', FakeObserver);
    const { tabs } = barInPage();
    bindScrollingTabs(tabs, '.open-tab', 120);
    expect(tabs.scrollLeft).toBe(120);
    expect(tabs.classList.contains('more-left')).toBe(true);
    expect(FakeObserver.all).toHaveLength(1);
    expect(FakeObserver.all[0]?.observed).toEqual([tabs, ...tabs.children]);
    tabs.scrollLeft = 0;
    tabs.onscroll?.(new Event('scroll'));
    expect(tabs.classList.contains('more-left')).toBe(false);
    const wheelEvent = new WheelEvent('wheel', { deltaY: 20, cancelable: true });
    tabs.onwheel?.(wheelEvent);
    expect(tabs.scrollLeft).toBe(20);
    FakeObserver.all[0]?.callback();
    expect(tabs.classList.contains('more-left')).toBe(true);
  });

  test('binding again, or with nothing, lets go of the last observer of that kind of bar', () => {
    vi.stubGlobal('ResizeObserver', FakeObserver);
    const { tabs } = barInPage();
    bindScrollingTabs(tabs, '.kind');
    bindScrollingTabs(tabs, '.kind');
    expect(FakeObserver.all.map((o) => o.disconnected)).toEqual([true, false]);
    bindScrollingTabs(null, '.kind');
    expect(FakeObserver.all.map((o) => o.disconnected)).toEqual([true, true]);
    bindScrollingTabs(undefined, '.other');
    expect(FakeObserver.all).toHaveLength(2);
  });

  test('a page with no ResizeObserver binds without one', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    const { tabs } = barInPage();
    expect(() => bindScrollingTabs(tabs, '.kind')).not.toThrow();
    expect(FakeObserver.all).toHaveLength(0);
  });
});

describe('<ScrollingTabs>', () => {
  test('starts the bar where it was and shows the open tab', () => {
    const scrolled: number[] = [];
    const view = render(
      <ScrollingTabs className="ws-tabs" role="tablist" activeSelector=".on" scrollLeft={30}>
        <span className="on">a</span>
      </ScrollingTabs>,
    );
    const tabs = need(view.container.querySelector<HTMLElement>('.ws-tabs'), 'bar');
    expect(tabs.getAttribute('role')).toBe('tablist');
    expect(tabs.scrollLeft).toBe(30);
    scrolled.push(tabs.scrollLeft);
    expect(scrolled).toEqual([30]);
  });

  test('gives the bar to its parent, and takes it back at unmount', () => {
    const seen: (HTMLDivElement | null)[] = [];
    const view = render(<ScrollingTabs className="ws-tabs" activeSelector=".on" barRef={(el) => seen.push(el)} />);
    expect(seen[0]).toBe(view.container.querySelector('.ws-tabs'));
    view.unmount();
    expect(seen.at(-1)).toBeNull();
  });

  test('the wheel moves it sideways, the fades follow its scroll, and the arrows scroll it', () => {
    const view = render(
      <ScrollingTabs className="ws-tabs" activeSelector=".on">
        <span className="on">a</span>
      </ScrollingTabs>,
    );
    const tabs = need(view.container.querySelector<HTMLElement>('.ws-tabs'), 'bar');
    Object.defineProperty(tabs, 'scrollWidth', { value: 500, configurable: true });
    Object.defineProperty(tabs, 'clientWidth', { value: 100, configurable: true });
    const calls: unknown[] = [];
    Object.defineProperty(tabs, 'scrollBy', {
      value: (options: ScrollToOptions) => {
        calls.push(options);
      },
    });
    const wheel = new WheelEvent('wheel', { deltaY: 25, cancelable: true });
    act(() => {
      tabs.dispatchEvent(wheel);
    });
    expect(wheel.defaultPrevented).toBe(true);
    expect(tabs.scrollLeft).toBe(25);
    tabs.scrollLeft = 50;
    fireEvent.scroll(tabs);
    expect(tabs.classList.contains('more-left')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Scroll the tabs right' }));
    fireEvent.click(screen.getByRole('button', { name: 'Scroll the tabs left' }));
    expect(calls).toEqual([
      { left: 60, behavior: 'smooth' },
      { left: -60, behavior: 'smooth' },
    ]);
  });

  test('follows the size of the bar and of its tabs, and lets go at unmount', () => {
    vi.stubGlobal('ResizeObserver', FakeObserver);
    const view = render(
      <ScrollingTabs className="ws-tabs" activeSelector=".on">
        <span className="on">a</span>
        <span>b</span>
      </ScrollingTabs>,
    );
    const tabs = need(view.container.querySelector<HTMLElement>('.ws-tabs'), 'bar');
    const observer = need(FakeObserver.all.at(-1), 'observer');
    expect(observer.observed).toEqual([tabs, ...tabs.children]);
    act(() => observer.callback());
    view.unmount();
    expect(observer.disconnected).toBe(true);
  });

  test('without a ResizeObserver it still draws and unmounts', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    const view = render(<ScrollingTabs className="ws-tabs" activeSelector=".on" />);
    expect(() => view.unmount()).not.toThrow();
  });

  test('draws the open tab again when the reveal key changes', () => {
    const view = render(<ScrollingTabs className="ws-tabs" activeSelector=".on" scrollLeft={10} revealKey="a" />);
    const tabs = need(view.container.querySelector<HTMLElement>('.ws-tabs'), 'bar');
    tabs.scrollLeft = 80;
    view.rerender(<ScrollingTabs className="ws-tabs" activeSelector=".on" scrollLeft={10} revealKey="b" />);
    expect(tabs.scrollLeft).toBe(10);
  });

  test('a scroll or an arrow click that arrives after the bar is gone does nothing', () => {
    const view = render(<ScrollingTabs className="ws-tabs" activeSelector=".on" />);
    const tabs = need(view.container.querySelector<HTMLElement>('.ws-tabs'), 'bar');
    const arrowButton = screen.getByRole('button', { name: 'Scroll the tabs left' });
    const onScroll = reactHandler(tabs, 'onScroll');
    const onClick = reactHandler(arrowButton, 'onClick');
    view.unmount();
    expect(() => {
      onScroll();
      onClick();
    }).not.toThrow();
  });
});
