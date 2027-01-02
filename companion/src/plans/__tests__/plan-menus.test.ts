// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';
import { PLAN_LIST_DEFAULTS, PLAN_NONE } from '@axiboard/shared/plans-list-model';

import { noPlans, planChip, planOptions } from '../plan-menus';

const choices = {
  projects: [
    { value: 'web', label: 'Web', count: 2 },
    { value: PLAN_NONE, label: 'No project', count: 1 },
  ],
  folders: [{ value: '/w/web', label: 'w/web', count: 2 }],
};
const prefs = (more: object = {}) => ({ ...PLAN_LIST_DEFAULTS, ...more });

describe('the chips over the plans', () => {
  it('offer the projects and the folders of the plans there are, with how many', () => {
    expect(planOptions('project', choices)).toEqual([
      { value: 'all', label: 'All projects' },
      { value: 'web', label: 'Web', hint: '2' },
      { value: PLAN_NONE, label: 'No project', hint: '1' },
    ]);
    expect(planOptions('folder', choices).map(({ label }) => label)).toEqual(['All folders', 'w/web']);
  });

  it('say what is chosen, and whether it hides some', () => {
    expect(planChip('group', prefs({ group: 'date' }), choices)).toEqual({ text: 'By date', hides: false });
    expect(planChip('date', prefs(), choices)).toEqual({ text: 'Any time', hides: false });
    expect(planChip('date', prefs({ date: 'week' }), choices)).toEqual({ text: 'Last 7 days', hides: true });
    expect(planChip('session', prefs({ session: 'none' }), choices)).toEqual({ text: 'No session found', hides: true });
    expect(planChip('folder', prefs({ folder: '/gone' }), choices)).toEqual({ text: 'All folders', hides: false });
  });

  it('say why no plan shows', () => {
    expect([noPlans(true, true), noPlans(true, false), noPlans(false, true)]).toEqual(['No plan matches the search and these filters.', 'No plan matches these filters.', 'No plans match.']);
    expect(noPlans(false, false)).toMatch(/^No plans yet/);
  });
});
