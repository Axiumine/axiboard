// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the history dialog asks of the main process: which of its sections can be had, and the request the choices make
// (shared/src/history-request.ts, which Axiboard Server uses too).
export { historyUnavailable as unavailable } from '../../../../shared/src/activity-text';
export { HISTORY_PERIODS, rangeReversed, requestOf, sectionsOf } from '../../../../shared/src/history-request';
export type { HistoryChoice } from '../../../../shared/src/history-request';
