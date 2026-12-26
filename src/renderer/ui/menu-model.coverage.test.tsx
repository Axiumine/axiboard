// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The placement math of menus: under an anchor or over it, kept inside the window; a submenu at the right, or at the left.
import { describe, expect, test } from 'vitest';
import { menuPlacement, submenuPlacement } from './menu-model';

const view = { innerWidth: 200, innerHeight: 100 };

describe('menuPlacement', () => {
  test('puts the menu at the point', () => {
    expect(menuPlacement({ w: 50, h: 30 }, { x: 10, y: 20 }, view)).toEqual({ left: 10, top: 20 });
  });

  test('keeps it 8px inside the window on the right and at the bottom', () => {
    expect(menuPlacement({ w: 50, h: 30 }, { x: 190, y: 95 }, view)).toEqual({ left: 142, top: 62 });
    expect(menuPlacement({ w: 500, h: 300 }, { x: 190, y: 95 }, view)).toEqual({ left: 8, top: 8 });
  });

  test('goes under its anchor, or over it when there is no room below', () => {
    const rect = { left: 20, top: 10, right: 60, bottom: 30 };
    expect(menuPlacement({ w: 50, h: 30 }, { anchorRect: rect }, view)).toEqual({ left: 20, top: 34 });
    expect(menuPlacement({ w: 50, h: 70 }, { anchorRect: rect }, view)).toEqual({ left: 20, top: 8 });
    expect(menuPlacement({ w: 50, h: 30 }, { anchorRect: { left: 20, top: 70, right: 60, bottom: 90 } }, view)).toEqual({ left: 20, top: 36 });
  });
});

describe('submenuPlacement', () => {
  test('goes at the right of its row, level with it', () => {
    expect(submenuPlacement({ w: 50, h: 30 }, { left: 10, top: 20, right: 60, bottom: 40 }, view)).toEqual({ left: 62, top: 15 });
  });

  test('goes at the left when there is no room at the right', () => {
    expect(submenuPlacement({ w: 50, h: 30 }, { left: 100, top: 20, right: 190, bottom: 40 }, view)).toEqual({ left: 48, top: 15 });
  });

  test('with no room on either side goes under its row, not over the menu it comes from, and stays inside the window', () => {
    expect(submenuPlacement({ w: 150, h: 30 }, { left: 20, top: 20, right: 180, bottom: 40 }, view)).toEqual({ left: 20, top: 40 });
    expect(submenuPlacement({ w: 150, h: 30 }, { left: 100, top: 20, right: 190, bottom: 40 }, view)).toEqual({ left: 42, top: 40 });
    expect(submenuPlacement({ w: 500, h: 30 }, { left: 100, top: 20, right: 190, bottom: 40 }, view)).toEqual({ left: 8, top: 40 });
  });

  test('goes over its row when there is no room under it either, and beside nothing it is lifted as before', () => {
    expect(submenuPlacement({ w: 150, h: 40 }, { left: 20, top: 60, right: 180, bottom: 80 }, view)).toEqual({ left: 20, top: 20 });
    expect(submenuPlacement({ w: 150, h: 70 }, { left: 20, top: 40, right: 180, bottom: 60 }, view)).toEqual({ left: 20, top: 22 });
  });

  test('is lifted when it would run past the bottom', () => {
    expect(submenuPlacement({ w: 50, h: 60 }, { left: 10, top: 80, right: 60, bottom: 100 }, view)).toEqual({ left: 62, top: 32 });
    expect(submenuPlacement({ w: 50, h: 400 }, { left: 10, top: 80, right: 60, bottom: 100 }, view)).toEqual({ left: 62, top: 8 });
  });
});
