// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ReactElement } from 'react';
import type { FactoryLevel } from '../../../common/factory/types';
import { LEVEL_LABELS } from '../../../../shared/src/factory-labels';

const LEVELS = Object.keys(LEVEL_LABELS) as FactoryLevel[];

interface LevelSelectProps {
  value: FactoryLevel;
  label: string;
  /** The furthest level offered: the one the project's autonomy allows (a run may go less far, never further). */
  highest?: FactoryLevel;
  /** Merging alone can be shut, until the project has enough merged jobs. */
  mergeLocked?: boolean;
  onChange: (level: FactoryLevel) => void;
}

/** How far a run goes: the levels up to `highest`, with their words. */
export function LevelSelect({ value, label, highest = 'merge', mergeLocked = false, onChange }: Readonly<LevelSelectProps>): ReactElement {
  const offered = LEVELS.slice(0, LEVELS.indexOf(highest) + 1);
  return (
    <select className="settings-select fx-level" aria-label={label} value={value} onChange={event => onChange(event.target.value as FactoryLevel)}>
      {offered.map(level => <option key={level} value={level} disabled={mergeLocked && level === 'merge'}>{LEVEL_LABELS[level]}</option>)}
    </select>
  );
}
