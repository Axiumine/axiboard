// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it, jest } from '@jest/globals';
import { loadPlanListPrefs, savePlanListPrefs } from '@axiboard/shared/plans-list-model';

import { planStorage } from '../plan-prefs';

const mockPrefs: Record<string, unknown> = {};
jest.mock('@/store/prefs', () => ({
  loadPrefs: () => mockPrefs,
  savePrefs: (patch: Record<string, unknown>) => Object.assign(mockPrefs, patch),
}));

describe("the Plans tab's choices", () => {
  it("are kept in the phone's prefs", () => {
    expect(loadPlanListPrefs(planStorage).group).toBe('project');
    savePlanListPrefs(planStorage, { group: 'date' });
    expect(loadPlanListPrefs(planStorage).group).toBe('date');
  });

  it('ignore a saved value that is not text', () => {
    mockPrefs['plans.sort'] = 42;
    expect(planStorage.getItem('plans.sort')).toBeNull();
  });
});
