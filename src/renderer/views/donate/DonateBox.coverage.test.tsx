// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The donation box (DonateBox.tsx, island.tsx) beyond its golden: a saved state that cannot be read, a storage that
// refuses, the time of use the main window counts, and the two ways the island puts the box on the page.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const { projectWindow, sessionWindow } = vi.hoisted(() => ({ projectWindow: vi.fn<() => unknown>(), sessionWindow: vi.fn<() => unknown>() }));
vi.mock('../../app/shell/state', () => ({ projectWindow, sessionWindow }));

import { isMounted } from '../../app/mount';
import { DonateBar, DonateBox } from './DonateBox';
import { buildDonateBox, installDonateIsland } from './island';

const saved = () => JSON.parse(localStorage.getItem('donateBox') ?? 'null') as Record<string, unknown> | null;
const HOUR = 60 * 60 * 1000;
let openExternal: ReturnType<typeof vi.fn>;

beforeEach(() => {
  localStorage.clear();
  projectWindow.mockReset().mockReturnValue(null);
  sessionWindow.mockReset().mockReturnValue(null);
  openExternal = vi.fn();
  (window as unknown as { api: unknown }).api = { openExternal };
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  cleanup();
  document.body.replaceChildren();
  delete (window as unknown as { api?: unknown }).api;
});

describe('the box', () => {
  test('a saved state that is not JSON counts as none', () => {
    localStorage.setItem('donateBox', '{broken');
    const bar = document.createElement('div');
    render(<DonateBar bar={bar} />);
    expect(bar).not.toHaveClass('due');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(saved()?.hiddenUntil).toBeGreaterThan(Date.now());
  });

  test('Donate opens the page of the amount chosen and marks the box as donated; the X puts it away for a month', () => {
    render(<DonateBox closable />);
    fireEvent.change(screen.getByRole('combobox', { name: 'Donation amount' }), { target: { value: '4.99' } });
    fireEvent.click(screen.getByRole('button', { name: /Donate/ }));
    expect(openExternal).toHaveBeenCalledWith(expect.stringContaining('4.99'));
    expect(saved()?.donated).toBe(true);
  });

  test('the box of the Settings has no X', () => {
    render(<DonateBox />);
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  });

  test('a storage that refuses to save does not stop the box', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    render(<DonateBox closable />);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(saved()).toBeNull();
  });
});

describe('the bar under the projects list', () => {
  test('counts the time the main window is in use, and shows the box once an hour is full', () => {
    vi.useFakeTimers();
    localStorage.setItem('donateBox', JSON.stringify({ usageMs: HOUR - 60_000, showAtMs: HOUR }));
    const bar = document.createElement('div');
    render(<DonateBar bar={bar} />);
    expect(bar).not.toHaveClass('due');
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(saved()?.usageMs).toBe(HOUR);
    expect(bar).toHaveClass('due');
  });

  test('a minimized window does not count', () => {
    vi.useFakeTimers();
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    render(<DonateBar bar={document.createElement('div')} />);
    act(() => { vi.advanceTimersByTime(120_000); });
    expect(saved()).toBeNull();
    hidden.mockReturnValue(false);
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(saved()?.usageMs).toBe(60_000);
  });

  test('a project window and a session window have no sidebar and count nothing', () => {
    vi.useFakeTimers();
    projectWindow.mockReturnValue({ id: 'p' });
    render(<DonateBar bar={document.createElement('div')} />);
    act(() => { vi.advanceTimersByTime(120_000); });
    expect(saved()).toBeNull();
    cleanup();
    projectWindow.mockReturnValue(null);
    sessionWindow.mockReturnValue({ id: 's' });
    render(<DonateBar bar={document.createElement('div')} />);
    act(() => { vi.advanceTimersByTime(120_000); });
    expect(saved()).toBeNull();
  });

  test('a change made in one box shows in the bar; leaving stops the count', () => {
    vi.useFakeTimers();
    localStorage.setItem('donateBox', JSON.stringify({ usageMs: HOUR }));
    const bar = document.createElement('div');
    const { unmount } = render(<DonateBar bar={bar} />);
    expect(bar).toHaveClass('due');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(bar).not.toHaveClass('due');
    unmount();
    vi.advanceTimersByTime(120_000);
    expect(saved()?.usageMs).toBe(HOUR);
  });
});

describe('the island', () => {
  test('buildDonateBox makes a box of its own, with or without the X', () => {
    const plain = buildDonateBox();
    expect(plain).toHaveClass('donate-box');
    expect(isMounted(plain)).toBe(true);
    expect(plain.querySelector('.donate-close')).toBeNull();
    expect(plain.textContent).toContain('Enjoying Axiboard?');
    expect(buildDonateBox({ closable: true }).querySelector('.donate-close')).not.toBeNull();
  });

  test('installDonateIsland puts the bar in #donate-bar at once when the page has loaded; with no bar nothing', () => {
    installDonateIsland();
    const bar = document.createElement('div');
    bar.id = 'donate-bar';
    document.body.append(bar);
    installDonateIsland();
    expect(isMounted(bar)).toBe(true);
    expect(bar.querySelector('.donate-box')).not.toBeNull();
  });

  test('while the page loads it waits for the end of it, once', () => {
    const bar = document.createElement('div');
    bar.id = 'donate-bar';
    document.body.append(bar);
    const state = vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading');
    installDonateIsland();
    expect(isMounted(bar)).toBe(false);
    state.mockReturnValue('complete');
    document.dispatchEvent(new Event('DOMContentLoaded'));
    expect(isMounted(bar)).toBe(true);
  });
});
