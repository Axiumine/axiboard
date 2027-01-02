// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tooltips of the sidebar's tabs: when they show, where they sit, when they go, and the button that opens a tool window.
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { SidebarTips, startSidebarTips } from './tips';
import { unchecked } from '../../../../testing/stand-in';

const api = { openToolWindow: vi.fn(), openProjectWindow: vi.fn(() => Promise.resolve(true)) };
let strip: HTMLElement;
let widthSpy: { mockRestore(): void };

function addTab(parent: HTMLElement, tip: string | null, windowKind?: string, rect = { left: 100, width: 40, bottom: 30 }): HTMLElement {
  const tab = parent.ownerDocument.createElement('button');
  tab.className = 'sidebar-tab';
  if (tip !== null) tab.dataset.tip = tip;
  if (windowKind) tab.dataset.window = windowKind;
  tab.getBoundingClientRect = () => ({ ...rect, top: 0, right: rect.left + rect.width, height: 30, x: rect.left, y: 0, toJSON: () => ({}) });
  parent.append(tab);
  return tab;
}

const tipEl = () => document.querySelector<HTMLElement>('.sidebar-tip');
const advance = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};

beforeEach(() => {
  vi.useFakeTimers();
  window.api = unchecked<typeof window.api>(api);
  api.openToolWindow.mockClear();
  widthSpy = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(80);
  strip = document.createElement('div');
  strip.id = 'sidebar-tabs';
  document.body.append(strip);
});

afterEach(() => {
  widthSpy.mockRestore();
  vi.useRealTimers();
  strip.remove();
});

describe('the tooltip', () => {
  test('hidden and empty until a tab is pointed at', () => {
    addTab(strip, 'Sessions');
    render(<SidebarTips strip={strip} />);
    expect(tipEl()?.hidden).toBe(true);
    expect(tipEl()?.getAttribute('role')).toBe('tooltip');
    expect(tipEl()?.id).toBe('');
    expect(tipEl()?.className).toBe('sidebar-tip');
    expect(tipEl()?.querySelector('.sidebar-tip-label')).toBeNull();
  });

  test('a tab pointed at shows its name after a moment, centered under it', () => {
    const tab = addTab(strip, 'Sessions');
    render(<SidebarTips strip={strip} />);
    fireEvent.mouseEnter(tab);
    advance(349);
    expect(tipEl()?.hidden).toBe(true);
    advance(1);
    expect(tipEl()?.hidden).toBe(false);
    expect(tipEl()?.id).toBe('sidebar-tip');
    expect(tipEl()?.querySelector('.sidebar-tip-label')?.textContent).toBe('Sessions');
    expect(tipEl()?.style.left).toBe('80px');
    expect(tipEl()?.style.top).toBe('36px');
    expect(tab.getAttribute('aria-describedby')).toBe('sidebar-tip');
    expect(tipEl()?.querySelector('.sidebar-tip-window')).toBeNull();
  });

  test('the tooltip stays inside the window on both sides', () => {
    const left = addTab(strip, 'Left', undefined, { left: 0, width: 20, bottom: 30 });
    const right = addTab(strip, 'Right', undefined, { left: 1000, width: 20, bottom: 30 });
    render(<SidebarTips strip={strip} />);
    fireEvent.mouseEnter(left);
    advance(350);
    expect(tipEl()?.style.left).toBe('6px');
    fireEvent.mouseEnter(right);
    expect(tipEl()?.style.left).toBe(`${window.innerWidth - 80 - 6}px`);
  });

  test('while one is shown the next tab shows at once, and the same tab again changes nothing', () => {
    const first = addTab(strip, 'Sessions');
    const second = addTab(strip, 'Projects');
    render(<SidebarTips strip={strip} />);
    fireEvent.mouseEnter(first);
    advance(350);
    fireEvent.mouseEnter(first);
    expect(tipEl()?.querySelector('.sidebar-tip-label')?.textContent).toBe('Sessions');
    fireEvent.mouseEnter(second);
    expect(tipEl()?.querySelector('.sidebar-tip-label')?.textContent).toBe('Projects');
    expect(second.getAttribute('aria-describedby')).toBe('sidebar-tip');
  });

  test('leaving a tab before the tooltip showed cancels it, and leaving a shown one hides it soon', () => {
    const tab = addTab(strip, 'Sessions');
    render(<SidebarTips strip={strip} />);
    fireEvent.mouseEnter(tab);
    advance(200);
    fireEvent.mouseLeave(tab);
    advance(1000);
    expect(tipEl()?.hidden).toBe(true);
    fireEvent.mouseEnter(tab);
    advance(350);
    fireEvent.mouseLeave(tab);
    advance(199);
    expect(tipEl()?.hidden).toBe(false);
    advance(1);
    expect(tipEl()?.hidden).toBe(true);
    expect(tab.hasAttribute('aria-describedby')).toBe(false);
  });

  test('a click on the tab hides it', () => {
    const tab = addTab(strip, 'Sessions');
    render(<SidebarTips strip={strip} />);
    fireEvent.mouseEnter(tab);
    advance(350);
    fireEvent.click(tab);
    expect(tipEl()?.hidden).toBe(true);
  });

  test('a tab with an empty name shows an empty tooltip', () => {
    const tab = addTab(strip, '');
    render(<SidebarTips strip={strip} />);
    fireEvent.mouseEnter(tab);
    advance(350);
    expect(tipEl()?.hidden).toBe(false);
    expect(tipEl()?.querySelector('.sidebar-tip-label')?.textContent).toBe('');
  });

  test('a tooltip that was due when the page went away shows nothing and breaks nothing', () => {
    const tab = addTab(strip, 'Sessions');
    const { unmount } = render(<SidebarTips strip={strip} />);
    fireEvent.mouseEnter(tab);
    unmount();
    advance(350);
    expect(tipEl()).toBeNull();
    expect(tab.getAttribute('aria-describedby')).toBe('sidebar-tip');
  });

  test('a tab without a name and a tab that is not a tab have no tooltip', () => {
    const nameless = addTab(strip, null);
    const other = document.createElement('button');
    other.className = 'other';
    other.dataset.tip = 'Other';
    strip.append(other);
    render(<SidebarTips strip={strip} />);
    fireEvent.mouseEnter(nameless);
    fireEvent.mouseEnter(other);
    advance(1000);
    expect(tipEl()?.hidden).toBe(true);
  });

  test('keyboard focus shows it, a blur hides it soon, unless the focus goes into the tooltip', () => {
    const tab = addTab(strip, 'Stats', 'stats');
    render(<SidebarTips strip={strip} />);
    const matches = vi.spyOn(tab, 'matches').mockReturnValue(false);
    fireEvent.focus(tab);
    expect(tipEl()?.hidden).toBe(true);
    matches.mockReturnValue(true);
    fireEvent.focus(tab);
    expect(tipEl()?.hidden).toBe(false);
    const button = tipEl()?.querySelector('.sidebar-tip-window');
    fireEvent.blur(tab, { relatedTarget: button });
    advance(1000);
    expect(tipEl()?.hidden).toBe(false);
    fireEvent.blur(tab, { relatedTarget: null });
    advance(200);
    expect(tipEl()?.hidden).toBe(true);
  });

  test('the pointer can move from the tab onto the tooltip, which keeps it, and off it, which hides it', () => {
    const tab = addTab(strip, 'Stats', 'stats');
    render(<SidebarTips strip={strip} />);
    fireEvent.mouseEnter(tab);
    advance(350);
    fireEvent.mouseLeave(tab);
    const tip = unchecked<HTMLElement>(tipEl());
    tip.dispatchEvent(new MouseEvent('mouseenter'));
    advance(1000);
    expect(tipEl()?.hidden).toBe(false);
    tip.dispatchEvent(new MouseEvent('mouseleave'));
    advance(200);
    expect(tipEl()?.hidden).toBe(true);
  });

  test('the focus leaving the tooltip hides it soon, unless it goes to the tab or stays inside', () => {
    const tab = addTab(strip, 'Stats', 'stats');
    render(<SidebarTips strip={strip} />);
    fireEvent.mouseEnter(tab);
    advance(350);
    const tip = unchecked<HTMLElement>(tipEl());
    const button = tip.querySelector('.sidebar-tip-window');
    fireEvent.focusOut(tip, { relatedTarget: tab });
    fireEvent.focusOut(tip, { relatedTarget: button });
    advance(1000);
    expect(tipEl()?.hidden).toBe(false);
    fireEvent.focusOut(tip, { relatedTarget: document.body });
    advance(200);
    expect(tipEl()?.hidden).toBe(true);
  });

  test('Escape, a blur of the window and a resize hide it, other keys do not, and nothing shown is nothing to hide', () => {
    const tab = addTab(strip, 'Sessions');
    render(<SidebarTips strip={strip} />);
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.mouseEnter(tab);
    advance(350);
    fireEvent.keyDown(document, { key: 'a' });
    expect(tipEl()?.hidden).toBe(false);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(tipEl()?.hidden).toBe(true);
    for (const event of ['blur', 'resize']) {
      fireEvent.mouseEnter(tab);
      act(() => {
        vi.advanceTimersByTime(0);
      });
      fireEvent.click(tab);
      fireEvent.mouseEnter(tab);
      advance(350);
      expect(tipEl()?.hidden).toBe(false);
      act(() => {
        window.dispatchEvent(new Event(event));
      });
      expect(tipEl()?.hidden).toBe(true);
    }
  });
});

describe('the tab that opens a window of its own', () => {
  test('its tooltip has a button, which opens the window and hides the tooltip', () => {
    const tab = addTab(strip, 'Task Manager', 'task-manager');
    render(<SidebarTips strip={strip} />);
    fireEvent.mouseEnter(tab);
    advance(350);
    expect(tipEl()?.className).toBe('sidebar-tip with-action');
    const button = tipEl()?.querySelector<HTMLElement>('.sidebar-tip-window');
    expect(button?.getAttribute('aria-label')).toBe('Open Task Manager in a window of its own');
    expect(button?.getAttribute('title')).toBe('Open in a window of its own');
    expect(button?.querySelector('svg')).not.toBeNull();
    const click = new MouseEvent('click', { bubbles: true });
    const stop = vi.spyOn(click, 'stopPropagation');
    act(() => {
      button?.dispatchEvent(click);
    });
    expect(stop).toHaveBeenCalled();
    expect(api.openToolWindow).toHaveBeenCalledWith('task-manager');
    expect(tipEl()?.hidden).toBe(true);
  });
});

describe('the button of the session map, over the lists', () => {
  test("has a tip as the tabs do, and a window of its own, which is every project's", () => {
    const button = addTab(document.body, 'Session map', 'session-map');
    button.id = 'session-map-btn';
    const { unmount } = render(<SidebarTips strip={strip} />);
    fireEvent.mouseEnter(button);
    advance(350);
    expect(tipEl()?.textContent).toContain('Session map');
    fireEvent.click(unchecked<HTMLElement>(tipEl()?.querySelector('.sidebar-tip-window')));
    expect(api.openProjectWindow).toHaveBeenCalledWith('*', 'map');
    expect(api.openToolWindow).not.toHaveBeenCalled();
    unmount();
    button.remove();
  });
});

describe('the tab of another window', () => {
  test("a tooltip for a tab in another document goes to that document's body and is placed by that window", () => {
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const otherDoc = unchecked<Document>(frame.contentDocument);
    const otherStrip = otherDoc.createElement('div');
    otherDoc.body.append(otherStrip);
    const tab = addTab(otherStrip, 'Sessions');
    render(<SidebarTips strip={otherStrip} />);
    fireEvent.mouseEnter(tab);
    advance(350);
    expect(otherDoc.querySelector<HTMLElement>('.sidebar-tip')?.hidden).toBe(false);
    expect(otherDoc.querySelector('.sidebar-tip-label')?.textContent).toBe('Sessions');
    frame.remove();
  });

  test('a document with no window and no body falls back to this page', () => {
    const bare = document.implementation.createDocument('http://www.w3.org/1999/xhtml', 'html');
    const bareStrip = bare.createElementNS('http://www.w3.org/1999/xhtml', 'div');
    const tab = bare.createElementNS('http://www.w3.org/1999/xhtml', 'button');
    tab.className = 'sidebar-tab';
    tab.setAttribute('data-tip', 'Bare');
    tab.getBoundingClientRect = () => ({ left: 100, width: 40, bottom: 30, top: 0, right: 140, height: 30, x: 100, y: 0, toJSON: () => ({}) });
    bareStrip.append(tab);
    render(<SidebarTips strip={bareStrip} />);
    act(() => {
      tab.dispatchEvent(new MouseEvent('mouseenter'));
    });
    advance(350);
    expect(tipEl()?.hidden).toBe(false);
    expect(tipEl()?.querySelector('.sidebar-tip-label')?.textContent).toBe('Bare');
  });
});

describe('in the column of a compact sidebar', () => {
  function column(): { list: HTMLElement; other: HTMLElement } {
    const sidebar = document.createElement('div');
    sidebar.id = 'sidebar';
    sidebar.className = 'collapsed';
    const lists = sidebar.appendChild(document.createElement('div'));
    lists.className = 'sidebar-lists';
    sidebar.append(strip);
    strip.prepend(lists);
    document.body.append(sidebar);
    return { list: addTab(lists, 'Projects'), other: addTab(strip, 'Stats') };
  }
  afterEach(() => document.getElementById('sidebar')?.remove());

  test('a button with a list has no tooltip, as its list has the name, and takes away one that is there', () => {
    const { list, other } = column();
    render(<SidebarTips strip={strip} />);
    fireEvent.mouseEnter(list);
    advance(1000);
    expect(tipEl()?.hidden).toBe(true);
    fireEvent.mouseEnter(other);
    advance(350);
    fireEvent.mouseEnter(list);
    expect(tipEl()?.hidden).toBe(true);
  });

  test('the tooltip of another button is beside the column, where it covers no button', () => {
    const { other } = column();
    render(<SidebarTips strip={strip} />);
    fireEvent.mouseEnter(other);
    advance(350);
    expect([tipEl()?.style.left, tipEl()?.style.top]).toEqual(['150px', '15px']);
  });

  test('a tooltip of the column that was due when the page went away is placed nowhere and breaks nothing', () => {
    const { other } = column();
    const { unmount } = render(<SidebarTips strip={strip} />);
    fireEvent.mouseEnter(other);
    unmount();
    advance(350);
    expect(tipEl()).toBeNull();
    expect(other.getAttribute('aria-describedby')).toBe('sidebar-tip');
  });
});

describe('startSidebarTips', () => {
  test('without the strip there is nothing to start', () => {
    strip.remove();
    expect(startSidebarTips()).toBe(false);
  });

  test('with the strip the tooltip is mounted for its tabs', () => {
    const tab = addTab(strip, 'Sessions');
    expect(startSidebarTips()).toBe(true);
    fireEvent.mouseEnter(tab);
    advance(350);
    expect(tipEl()?.hidden).toBe(false);
  });
});
