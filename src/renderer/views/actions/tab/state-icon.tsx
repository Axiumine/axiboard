// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A state's icon, coloured by its bucket, with its words for a screen reader.
import type * as React from 'react';
import type * as AM from '../../../../../shared/src/actions-model';
import { ACT_ICONS } from './icons';

export function StateIcon({ state, size = 14 }: Readonly<{ state: AM.RunStateInfo | null; size?: number }>): React.ReactElement {
  const s = state || { bucket: 'queued' as const, label: '', a11y: '' };
  const icon = ACT_ICONS[s.bucket];
  return (
    <span className={`act-state act-state--${s.bucket}`} title={s.label} role="img" aria-label={s.a11y || s.label}>
      {icon(size)}
    </span>
  );
}
