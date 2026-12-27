// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// window.__ax.dev (dev-bridge.ts): the shell's state as the drivers read it, read-only, and the two actions they run.
import { afterEach, describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  loadProjects: vi.fn(() => Promise.resolve()),
  openDroppedFiles: vi.fn(() => Promise.resolve()),
}));

vi.mock('./shell/projects', () => ({ loadProjects: mocks.loadProjects }));
vi.mock('../views/files/files-view', () => ({ openDroppedFiles: mocks.openDroppedFiles }));

import { installDevBridge } from './dev-bridge';
import { app } from './shell/state';

/** The dev hooks of the bridge, which a test has installed. */
function devHooks() {
  const dev = window.__ax?.dev;
  if (!dev) throw new Error('the dev hooks are not installed');
  return dev;
}

afterEach(() => {
  delete window.__ax;
  mocks.loadProjects.mockClear();
  mocks.openDroppedFiles.mockClear();
});

describe('installDevBridge', () => {
  test('puts the dev hooks on the bridge, and installs the bridge when it is not there', () => {
    expect(window.__ax).toBeUndefined();
    installDevBridge();
    expect(window.__ax?.dev).toBeDefined();
    const first = window.__ax;
    installDevBridge();
    expect(window.__ax).toBe(first);
  });

  test("the state it shows is the shell's, read through and never written", () => {
    installDevBridge();
    const shown = devHooks().app as Record<string, unknown>;
    app.activeTab = 'projects';
    expect(shown.activeTab).toBe('projects');
    expect(() => {
      'use strict';
      shown.activeTab = 'plans';
    }).toThrow(TypeError);
    expect(Reflect.set(shown, 'activeTab', 'plans')).toBe(false);
    expect(Reflect.defineProperty(shown, 'extra', { value: 1 })).toBe(false);
    expect(Reflect.deleteProperty(shown, 'activeTab')).toBe(false);
    expect(app.activeTab).toBe('projects');
    app.activeTab = 'sessions';
  });

  test("loadProjects and openDroppedFiles are the shell's, with what the driver gave them", async () => {
    installDevBridge();
    const dev = devHooks();
    await dev.loadProjects({ resort: true, reason: 'test' });
    await dev.loadProjects();
    expect(mocks.loadProjects.mock.calls).toEqual([[{ resort: true, reason: 'test' }], [undefined]]);
    await dev.openDroppedFiles(['/a.txt'], 'window');
    expect(mocks.openDroppedFiles).toHaveBeenCalledWith(['/a.txt'], 'window');
  });
});
