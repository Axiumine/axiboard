// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The mobile app access island: nothing without the preload's api or without the header's button, else the dialog in the body.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const setup = vi.hoisted(() => ({ controller: null as { label: string; open?: () => void } | null, calls: 0 }));

vi.mock('./RemoteAccess', () => ({
  setupRemoteAccess: () => {
    setup.calls++;
    return setup.controller;
  },
  RemoteAccessDialog: ({ controller }: { controller: { label: string } }) => <p id="remote-dialog">{controller.label}</p>,
}));

import { installRemoteAccessIsland, openRemoteAccess } from './island';

beforeEach(() => {
  setup.calls = 0;
  setup.controller = null;
});

afterEach(() => {
  Reflect.deleteProperty(window, 'api');
  document.body.innerHTML = '';
});

test('without the preload api nothing is set up', () => {
  setup.controller = { label: 'ignored' };
  installRemoteAccessIsland();
  expect(setup.calls).toBe(0);
  expect(document.getElementById('remote-dialog')).toBeNull();
});

test('without the header button (no controller) no dialog is mounted', () => {
  Object.assign(window, { api: {} });
  installRemoteAccessIsland();
  expect(setup.calls).toBe(1);
  expect(document.getElementById('remote-dialog')).toBeNull();
  expect(document.body.children).toHaveLength(0);
});

test('with a controller the dialog is mounted in a hidden host at the end of the body', () => {
  Object.assign(window, { api: {} });
  setup.controller = { label: 'paired' };
  installRemoteAccessIsland();
  const dialog = document.getElementById('remote-dialog');
  expect(dialog?.textContent).toBe('paired');
  const host = dialog?.parentElement;
  expect(host?.hidden).toBe(true);
  expect(host?.parentElement).toBe(document.body);
});

test('another view opens the dialog, once it is there', async () => {
  vi.resetModules();
  const fresh = await import('./island');
  expect(() => {
    fresh.openRemoteAccess();
  }).not.toThrow();
  Object.assign(window, { api: {} });
  const open = vi.fn();
  setup.controller = { label: 'paired', open };
  installRemoteAccessIsland();
  openRemoteAccess();
  expect(open).toHaveBeenCalledTimes(1);
});
