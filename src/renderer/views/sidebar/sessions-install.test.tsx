// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Sessions list's install step: its modules are imported by their callers, so the page has nothing to subscribe.
import { expect, test } from 'vitest';
import { installSidebarSessions } from './sessions-install';

test('installing the list does nothing to the page and returns nothing', () => {
  const before = document.documentElement.outerHTML;
  const globals = Object.keys(window).length;
  installSidebarSessions();
  expect(document.documentElement.outerHTML).toBe(before);
  expect(Object.keys(window)).toHaveLength(globals);
});
