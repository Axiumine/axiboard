// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ReactElement } from 'react';
import type { FactoryLevel } from '../../../common/factory/types';
import { LEVEL_LABELS } from './labels';

const LEVELS = Object.keys(LEVEL_LABELS) as FactoryLevel[];

/** How far the factory goes: the three levels, with their words. Merging alone can be shut, until the project has enough merged jobs. */
export function LevelSelect({ value, label, mergeLocked = false, onChange }: Readonly<{ value: FactoryLevel; label: string; mergeLocked?: boolean; onChange: (level: FactoryLevel) => void }>): ReactElement {
  return (
    <select className="settings-select fx-level" aria-label={label} value={value} onChange={event => onChange(event.target.value as FactoryLevel)}>
      {LEVELS.map(level => <option key={level} value={level} disabled={mergeLocked && level === 'merge'}>{LEVEL_LABELS[level]}</option>)}
    </select>
  );
}
