// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useContext, useState } from 'react';

import { HeaderButton } from '@/components/HeaderButton';
import { needShell } from '@/shell/shell';
import { InWindow } from './in-window';

/** The pin of a window of its own, as the desktop's have: it stays above the others until it is taken off. */
export function WindowPin() {
  const isInWindow = useContext(InWindow);
  const [isOn, setOn] = useState(false);
  if (!isInWindow) return null;
  const toggle = () => {
    needShell().windows.setOnTop(!isOn);
    setOn(!isOn);
  };
  return <HeaderButton icon={isOn ? 'pin' : 'pin-outline'} accessibilityLabel={isOn ? 'Do not keep this window on top' : 'Keep this window on top'} onPress={toggle} />;
}
