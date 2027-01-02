// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The filters of the list are the shared module's, which the phone app has too; here are the tabs over it.
import type { MrState } from './model';

export { DRAFTS, FILTERS, FILTER_CHOICES, SORTS, anyOn, cleared, isOn, listOptions, type FilterKey } from '../../../../../shared/src/gitlab-mr-filter';

export const STATE_TABS: readonly [state: MrState, label: string][] = [
  ['opened', 'Open'],
  ['merged', 'Merged'],
  ['closed', 'Closed'],
  ['all', 'All'],
];
