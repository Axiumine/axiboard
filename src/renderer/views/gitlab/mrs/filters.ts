// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the list is asked for: the filters of the view as the options of a call to main, which of them are on, and the
// words of the menus (the sorts, the draft choice). Shared with Axiboard Server (shared/src/gitlab-mr-filters.ts).
import type { MrState } from './model';

export { anyOn, cleared, DRAFTS, isOn, listOptions, SORTS } from '../../../../../shared/src/gitlab-mr-filters';
export type { FilterKey } from '../../../../../shared/src/gitlab-mr-filters';

export const STATE_TABS: readonly [state: MrState, label: string][] = [
  ['opened', 'Open'],
  ['merged', 'Merged'],
  ['closed', 'Closed'],
  ['all', 'All'],
];
