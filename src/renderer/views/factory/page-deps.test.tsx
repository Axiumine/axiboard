// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const helpers = vi.hoisted(() => ({
  selectedProject: vi.fn(),
  projectTab: vi.fn(),
}));
vi.mock('../projects/helpers-island', () => ({ projectHelpers: () => helpers }));

import { factoryInFront, pageDeps } from './page-deps';

let body: HTMLElement;
let visibility: DocumentVisibilityState;

beforeEach(() => {
  body = document.createElement('div');
  document.body.append(body);
  visibility = 'visible';
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
  helpers.selectedProject.mockReset().mockReturnValue({ id: 'p1' });
  helpers.projectTab.mockReset().mockReturnValue('factory');
});
afterEach(() => {
  body.remove();
  Reflect.deleteProperty(document, 'visibilityState');
});

describe('pageDeps', () => {
  test('read the page: the selected project id, or none, and the tab of a project', () => {
    expect(pageDeps.selectedProjectId()).toBe('p1');
    helpers.selectedProject.mockReturnValue(null);
    expect(pageDeps.selectedProjectId()).toBeUndefined();
    expect(pageDeps.projectTab('p1')).toBe('factory');
    expect(helpers.projectTab).toHaveBeenCalledWith('p1');
  });
});

describe('factoryInFront', () => {
  test('is true when the body is in the page, the project is selected, it shows the Factory tab and the document is visible', () => {
    expect(factoryInFront('p1', body)).toBe(true);
  });

  test('is false for each thing that is not so', () => {
    body.remove();
    expect(factoryInFront('p1', body)).toBe(false);
    document.body.append(body);
    visibility = 'hidden';
    expect(factoryInFront('p1', body)).toBe(false);
    visibility = 'visible';
    helpers.selectedProject.mockReturnValue({ id: 'other' });
    expect(factoryInFront('p1', body)).toBe(false);
    helpers.selectedProject.mockReturnValue({ id: 'p1' });
    helpers.projectTab.mockReturnValue('overview');
    expect(factoryInFront('p1', body)).toBe(false);
  });
});
