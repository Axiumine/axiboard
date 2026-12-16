// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The donation box of the Settings (DonateBox.tsx, island.tsx) beyond its golden: the element the Settings append, the
// amount chosen and the page Donate opens, and nothing saved.
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { isMounted, unmountIsland } from '../../app/mount';
import { buildDonateBox } from './island';

const openExternal = vi.fn();

beforeEach(() => {
  localStorage.clear();
  openExternal.mockReset();
  (window as unknown as { api: unknown }).api = { openExternal };
});
afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  delete (window as unknown as { api?: unknown }).api;
});

test('buildDonateBox makes a box of its own, without an X', () => {
  const box = buildDonateBox();
  document.body.append(box);
  expect(box).toHaveClass('donate-box');
  expect(isMounted(box)).toBe(true);
  expect(box.textContent).toContain('Support the work done so far with a donation.');
  expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  act(() => { unmountIsland(box); });
});

test('Donate opens the page of the amount chosen, and keeps nothing', () => {
  const box = buildDonateBox();
  document.body.append(box);
  fireEvent.change(screen.getByRole('combobox', { name: 'Donation amount' }), { target: { value: '4.99' } });
  fireEvent.click(screen.getByRole('button', { name: /Donate/ }));
  expect(openExternal).toHaveBeenCalledExactlyOnceWith('https://www.paypal.com/paypalme/vinf/4.99EUR');
  expect(localStorage).toHaveLength(0);
  act(() => { unmountIsland(box); });
});
