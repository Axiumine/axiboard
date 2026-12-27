// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect, useRef, type ReactNode } from 'react';
import { View, type ViewInstance } from 'react-native';

/** What another place may ask to see: when it is wanted, `onReveal` is given its view, once it is laid out. */
export function Sought({ isWanted, onReveal, children }: { isWanted: boolean; onReveal: (row: ViewInstance) => void; children: ReactNode }) {
  const row = useRef<ViewInstance>(null);
  const isLaidOut = useRef(false);
  const reveal = () => {
    if (isWanted && isLaidOut.current && row.current) onReveal(row.current);
  };
  // One asked for while its tab is there already is not laid out again.
  useEffect(reveal);
  return (
    // Kept as a view of its own on Android, to be measured.
    <View
      ref={row}
      collapsable={false}
      onLayout={() => {
        isLaidOut.current = true;
        reveal();
      }}
    >
      {children}
    </View>
  );
}
