// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Settings island: nothing on a page without #settings-viewer-body, else the controller and the licenses dialog's host.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const setup = vi.hoisted(() => ({ calls: 0, licenses: { name: 'store' } }));

vi.mock('./SettingsPanel', () => ({
  setupSettings: () => {
    setup.calls++;
    return { licenses: setup.licenses };
  },
}));
vi.mock('./LicensesDialog', () => ({
  LicensesDialog: ({ store }: { store: { name: string } }) => <p id="licenses-dialog">{store.name}</p>,
}));

import { installSettingsIsland } from './island';

beforeEach(() => {
  setup.calls = 0;
});

afterEach(() => {
  document.body.innerHTML = '';
});

test('a page without the settings body is left alone', () => {
  installSettingsIsland();
  expect(setup.calls).toBe(0);
  expect(document.getElementById('licenses-dialog')).toBeNull();
});

test('the page with its body sets the controller up and mounts the licenses dialog in a hidden host', () => {
  document.body.innerHTML = '<div id="settings-viewer-body"></div>';
  installSettingsIsland();
  expect(setup.calls).toBe(1);
  const dialog = document.getElementById('licenses-dialog');
  expect(dialog?.textContent).toBe('store');
  expect(dialog?.parentElement?.hidden).toBe(true);
  expect(dialog?.parentElement?.parentElement).toBe(document.body);
});
