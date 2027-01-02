// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The colours of the session map, from the app's theme.
import { STATE_COLORS } from '@/components/SessionFacts';
import { colors } from '@/theme';
import type { MapPalette } from '@axiboard/shared/session-map/export-svg';
import type { RowState } from '@axiboard/shared/session-state-word';

/** The dot and the word of each state, as the rows have them. */
export const MAP_STATE_COLORS: Readonly<Record<RowState, string>> = {
  attention: STATE_COLORS.attention,
  working: STATE_COLORS.busy,
  awaiting: STATE_COLORS.awaiting,
  ready: STATE_COLORS.unread,
  idle: STATE_COLORS.running,
  stopped: colors.textFaint,
};

export const MAP_PALETTE: MapPalette = {
  ground: colors.background,
  card: colors.raised,
  border: colors.border,
  text: colors.text,
  dim: colors.textFaint,
  started: colors.accent,
  asked: '#55a8c9',
  made: '#77778c',
  states: MAP_STATE_COLORS,
};
