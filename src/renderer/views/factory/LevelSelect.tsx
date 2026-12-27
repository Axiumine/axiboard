// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ReactElement } from 'react';
import type { FactoryLevel } from '../../../common/factory/types';
import { LEVEL_LABELS } from '../../../../shared/src/factory-labels';
import { levelsUpTo } from '../../../../shared/src/factory-queue-lists';
import { present } from '../../../common/present';

interface LevelSelectProps {
  value: FactoryLevel;
  label: string;
  /** The furthest level offered: the one the project's autonomy allows (a run may go less far, never further). */
  highest?: FactoryLevel;
  onChange: (level: FactoryLevel) => void;
}

/** How far a run goes: the levels up to `highest`, with their words. */
export function LevelSelect({ value, label, highest = 'merge', onChange }: Readonly<LevelSelectProps>): ReactElement {
  const offered = levelsUpTo(highest);
  return (
    <select
      className="settings-select fx-level"
      aria-label={label}
      value={value}
      onChange={(event) =>
        onChange(
          present(
            offered.find((level) => level === event.target.value),
            'level',
          ),
        )
      }
    >
      {offered.map((level) => (
        <option key={level} value={level}>
          {LEVEL_LABELS[level]}
        </option>
      ))}
    </select>
  );
}
