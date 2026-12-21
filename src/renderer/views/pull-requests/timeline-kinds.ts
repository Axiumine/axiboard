// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A timeline item's kind says what it holds: a commit, an event, else a message.
import type { PrCommit, PrEvent, PrTimelineItem } from './conversation';

const isCommit = (item: PrTimelineItem): item is PrTimelineItem & PrCommit => item.kind === 'commit';
const isEvent = (item: PrTimelineItem): item is PrTimelineItem & PrEvent => item.kind === 'event';

export { isCommit, isEvent };
