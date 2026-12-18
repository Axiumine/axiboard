// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ReactElement } from 'react';
import type { FactoryLevel } from '../../../common/factory/types';
import { LEVEL_LABELS } from './labels';

const LEVELS = Object.keys(LEVEL_LABELS) as FactoryLevel[];

/** How far the factory goes: the three levels, with their words. */
export function LevelSelect({ value, label, onChange }: Readonly<{ value: FactoryLevel; label: string; onChange: (level: FactoryLevel) => void }>): ReactElement {
  return (
    <select className="settings-select fx-level" aria-label={label} value={value} onChange={event => onChange(event.target.value as FactoryLevel)}>
      {LEVELS.map(level => <option key={level} value={level}>{LEVEL_LABELS[level]}</option>)}
    </select>
  );
}
