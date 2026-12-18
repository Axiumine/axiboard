// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { isMounted, unmountIsland } from '../../app/mount';
import type { PProject } from '../projects/types';
import { renderFactoryTab } from './factory-island';
import { installApi, restoreApi, stateOf } from './panels.scenarios';

const project = { id: 'p1', name: 'Shop', root: '/work', sessions: [] } as PProject;
let body: HTMLElement;

beforeEach(() => {
  installApi({ getFactoryState: vi.fn().mockResolvedValue(stateOf()), onFactoryChanged: vi.fn(() => () => undefined) });
  body = document.createElement('div');
  document.body.append(body);
});

afterEach(() => {
  if (isMounted(body)) unmountIsland(body, { sync: true });
  body.remove();
  restoreApi();
});

describe('renderFactoryTab', () => {
  test('mounts the tab in the body at once', () => {
    renderFactoryTab(project, body);
    expect(isMounted(body)).toBe(true);
    expect(body.textContent).toContain('Loading the factory...');
  });

  test('draws it anew in a body that has one already', async () => {
    renderFactoryTab(project, body);
    renderFactoryTab(project, body);
    expect(body.querySelectorAll('.fx-tab-root')).toHaveLength(1);
    expect(await vi.waitFor(() => body.textContent.includes('Enable the factory...') || Promise.reject(new Error('not yet')))).toBe(true);
  });

  test('goes on when the old root cannot be unmounted', () => {
    renderFactoryTab(project, body);
    body.replaceChildren(document.createElement('p'));
    expect(() => renderFactoryTab(project, body)).not.toThrow();
    expect(body.querySelectorAll('.fx-tab-root')).toHaveLength(1);
  });
});
