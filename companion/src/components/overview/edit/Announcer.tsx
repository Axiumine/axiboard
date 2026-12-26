// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect, useRef } from 'react';
import { AccessibilityInfo } from 'react-native';

import type { EditState } from '@axiboard/shared/overview/edit-store';

/** Says each step to a screen reader, once: not again when the screen is built again around the edit. */
export function Announcer({ last: { turn, text } }: { last: EditState['last'] }) {
  const said = useRef(turn);
  useEffect(() => {
    if (said.current === turn) return;
    said.current = turn;
    AccessibilityInfo.announceForAccessibility(text);
  }, [turn, text]);
  return null;
}
