// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// list-island.ts: installing the project list: the environments of the page, and the grouping combo once the page has it.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ wireGroupSelect: vi.fn(), installPageEnvs: vi.fn() }));

vi.mock('./drawers-render', () => ({ wireGroupSelect: mocks.wireGroupSelect }));
vi.mock('./page-envs', () => ({ installPageEnvs: mocks.installPageEnvs }));

import { installProjectList } from './list-island';

beforeEach(() => {
  vi.resetAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('installProjectList', () => {
  test('installs the environments and wires the combo at once when the page has loaded', () => {
    installProjectList();
    expect(mocks.installPageEnvs).toHaveBeenCalledTimes(1);
    expect(mocks.wireGroupSelect).toHaveBeenCalledTimes(1);
  });

  test('wires the combo once the page has loaded, and only once, when it is still loading', () => {
    vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading');
    installProjectList();
    expect(mocks.installPageEnvs).toHaveBeenCalledTimes(1);
    expect(mocks.wireGroupSelect).not.toHaveBeenCalled();
    document.dispatchEvent(new Event('DOMContentLoaded'));
    document.dispatchEvent(new Event('DOMContentLoaded'));
    expect(mocks.wireGroupSelect).toHaveBeenCalledTimes(1);
  });
});
