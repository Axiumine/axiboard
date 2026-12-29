// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { jobBesideList } from '../run-model';

// The rest of the run view is shared/src/factory-run-view.ts, tested with the desktop's suite.
describe('where a job opens', () => {
  it('beside the list from a full tablet up, and in place of the tab on a phone or a small tablet', () => {
    expect([360, 599, 600, 743].map(jobBesideList)).toEqual([false, false, false, false]);
    expect([744, 1024, 1600].map(jobBesideList)).toEqual([true, true, true]);
  });
});
