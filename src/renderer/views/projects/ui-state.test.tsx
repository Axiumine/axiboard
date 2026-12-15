// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar's open drawers survive an app restart: a new window starts with an empty
// sessionStorage and the same localStorage.
import { beforeEach, expect, test } from 'vitest';
import { createProjectsUi, saveProjectsUi } from './ui-state';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

test('open project drawers and the No project row are back after a restart', () => {
  const ui = createProjectsUi();
  ui.expandedProjects.p1 = true;
  ui.expandedProjects.p2 = true;
  ui.otherOpen = true;
  saveProjectsUi(ui);

  sessionStorage.clear(); // the window is new, the profile is the same
  const again = createProjectsUi();
  expect(again.expandedProjects).toEqual({ p1: true, p2: true });
  expect(again.otherOpen).toBe(true);
});

test('a drawer closed before the restart stays closed', () => {
  const ui = createProjectsUi();
  ui.expandedProjects.p1 = true;
  saveProjectsUi(ui);
  delete ui.expandedProjects.p1;
  ui.otherOpen = false;
  saveProjectsUi(ui);

  sessionStorage.clear();
  const again = createProjectsUi();
  expect(again.expandedProjects).toEqual({});
  expect(again.otherOpen).toBe(false);
});
