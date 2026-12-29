// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One copy for the phone and for the terminal: shared/src/factory-run-view.ts.

import { layoutClass } from '@/layout/size';

export * from '@axiboard/shared/factory-run-view';

/**
 * Whether a job opens beside the list, as the desktop's panel does, in a window `width` dp wide: a full tablet or a wide window of
 * Axiboard Remote, not a phone. The run section stays above the list then; on a narrow screen the job takes the tab.
 */
export const jobBesideList = (width: number): boolean => layoutClass(width) === 'expanded';
