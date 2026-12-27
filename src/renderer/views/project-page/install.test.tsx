// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// install.ts, shell-install.ts, tabs-install.ts and lazy.ts: what installing the project page does as the islands bundle loads.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/must';

const mocks = vi.hoisted(() => ({
  installProjectWindow: vi.fn(),
  installActivity: vi.fn(),
  observeProjectViewer: vi.fn(),
  closeOnMenu: vi.fn<(close: () => void) => void>(),
  closeProjectPopover: vi.fn(),
  onProjectPlanChanged: vi.fn(),
  onProjectNoteChanged: vi.fn(),
  onProjectPlanStraggler: vi.fn(),
  installProjectVisit: vi.fn<(page: { project(): unknown; viewer(): unknown }) => void>(),
  selectedProject: vi.fn(),
}));

vi.mock('./project-visit', () => ({ installProjectVisit: mocks.installProjectVisit }));
vi.mock('./shell-page', () => ({ call: { selectedProject: mocks.selectedProject } }));
vi.mock('../activity/install', () => ({ installActivity: mocks.installActivity }));
vi.mock('./project-window', () => ({ installProjectWindow: mocks.installProjectWindow }));
vi.mock('./routing', () => ({ observeProjectViewer: mocks.observeProjectViewer }));
vi.mock('../../ui/context-menu', () => ({ closeOnMenu: mocks.closeOnMenu }));
vi.mock('./move-popover', () => ({ closeProjectPopover: mocks.closeProjectPopover }));
vi.mock('./plan-events', () => ({
  onProjectPlanChanged: mocks.onProjectPlanChanged,
  onProjectNoteChanged: mocks.onProjectNoteChanged,
  onProjectPlanStraggler: mocks.onProjectPlanStraggler,
}));

import { lazy } from './lazy';
import { installProjectPage } from './install';
import { installProjectShell } from './shell-install';
import { installProjectTabs } from './tabs-install';
import { partly } from '../../../../testing/stand-in';

beforeEach(() => {
  vi.clearAllMocks();
  Reflect.deleteProperty(window, 'api');
});

describe('installProjectShell', () => {
  test('sets up the window state first, then lets the terminal follow the project viewer', () => {
    const order: string[] = [];
    mocks.installProjectWindow.mockImplementation(() => {
      order.push('window');
    });
    mocks.observeProjectViewer.mockImplementation(() => {
      order.push('observe');
    });
    installProjectShell();
    expect(order).toEqual(['window', 'observe']);
  });

  test('the visit of a project is followed on the page: the project that is selected, and the element it is shown in', () => {
    installProjectShell();
    const page = must(mocks.installProjectVisit.mock.calls[0])[0];
    mocks.selectedProject.mockReturnValue({ id: 'p1' });
    const viewer = document.body.appendChild(document.createElement('div'));
    viewer.id = 'project-viewer';
    expect([page.project(), page.viewer()]).toEqual([{ id: 'p1' }, viewer]);
    viewer.remove();
  });
});

describe('installProjectTabs', () => {
  test('makes a menu that opens close the Move popover, and subscribes to the plan and note events', () => {
    const api = { onProjectPlanChanged: vi.fn(), onProjectNoteChanged: vi.fn(), onProjectPlanStraggler: vi.fn() };
    window.api = partly<typeof window.api>(api);
    installProjectTabs();
    expect(api.onProjectPlanChanged).toHaveBeenCalledWith(mocks.onProjectPlanChanged);
    expect(api.onProjectNoteChanged).toHaveBeenCalledWith(mocks.onProjectNoteChanged);
    expect(api.onProjectPlanStraggler).toHaveBeenCalledWith(mocks.onProjectPlanStraggler);
    const close = must(mocks.closeOnMenu.mock.calls[0])[0];
    close();
    expect(mocks.closeProjectPopover).toHaveBeenCalledTimes(1);
  });

  test('works in a page whose preload lacks the events', () => {
    installProjectTabs();
    window.api = partly<typeof window.api>({});
    installProjectTabs();
    expect(mocks.closeOnMenu).toHaveBeenCalledTimes(2);
  });
});

describe('installProjectPage', () => {
  test("installs the shell, the tabs and the Activity tab's way to open a session", () => {
    installProjectPage();
    expect(mocks.installProjectWindow).toHaveBeenCalledTimes(1);
    expect(mocks.observeProjectViewer).toHaveBeenCalledTimes(1);
    expect(mocks.closeOnMenu).toHaveBeenCalledTimes(1);
    expect(mocks.installActivity).toHaveBeenCalledTimes(1);
  });
});

describe('lazy', () => {
  test('looks the function up when it is called, and passes the arguments and the result through', () => {
    let target = vi.fn((a: number, b: number) => a + b);
    const forward = lazy(() => target);
    expect(forward(1, 2)).toBe(3);
    const replaced = vi.fn((a: number, b: number) => a * b);
    target = replaced;
    expect(forward(3, 4)).toBe(12);
    expect(replaced).toHaveBeenCalledWith(3, 4);
  });
});
