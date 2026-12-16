// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shell-state.ts: what the shell's modules read of the page, each looked up when it is used.
import { afterEach, describe, expect, test, vi } from 'vitest';

const helpers = vi.hoisted(() => ({ ui: { working: true } }));
vi.mock('../projects/helpers-island', () => ({ projectsUi: () => helpers.ui }));

import { asSession, mainEl, projectViewerEl, ui } from './shell-state';

afterEach(() => {
  document.body.replaceChildren();
});

describe('shell-state', () => {
  test('ui is the Projects view state of the helpers', () => {
    expect(ui()).toBe(helpers.ui);
  });

  test('projectViewerEl finds the project viewer when it is asked for, or none', () => {
    expect(projectViewerEl()).toBeNull();
    const viewer = document.createElement('div');
    viewer.id = 'project-viewer';
    document.body.append(viewer);
    expect(projectViewerEl()).toBe(viewer);
  });

  test('mainEl finds the main area when it is asked for', () => {
    const main = document.createElement('div');
    main.id = 'main';
    document.body.append(main);
    expect(mainEl()).toBe(main);
  });

  test('asSession hands a session row back as it is', () => {
    const row = { sessionId: 's1' };
    expect(asSession(row)).toBe(row);
  });
});
