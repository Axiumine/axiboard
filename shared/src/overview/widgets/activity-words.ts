// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// activity-words.ts — what the widgets of the Activity tab have in common: the time they count over, what they open, and how
// they say that the transcripts of before are still being read.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { ActivitySource } from '../sources-activity';
import type { Action, WidgetView } from '../types';
import { numberText } from './git-words';

const ACTIVITY: Action = { op: 'open-tab', tab: 'activity' };

/** What they count over: the period the Activity tab opens with. */
const DAYS = '30 days';

/** “Still reading: 40 of 120”; empty once everything was read. */
const readingText = ({ progress }: ActivitySource): string => (progress ? `Still reading: ${numberText(progress.done)} of ${numberText(progress.total)}` : '');

function readingNote(source: ActivitySource): { note?: string } {
  const note = readingText(source);
  return note ? { note } : {};
}

/** Nothing to show so far: while the past is read there may be something in it. */
const emptyView = (source: ActivitySource, text: string): WidgetView => ({ state: 'empty', text: [text, readingText(source)].filter(Boolean).join(' · ') });

export { ACTIVITY, DAYS, emptyView, readingNote };
