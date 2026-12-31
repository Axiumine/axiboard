// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The settings the first steps show: the ones of Settings, each saved as it changes.
import * as React from 'react';
import { FieldState } from '../settings/field-state';
import { useSavedSettings } from '../settings/saved-settings';
import type { SavedSettings } from '../settings/saved-settings';

export interface StepSettings {
  values: SavedSettings;
  fields: FieldState;
  set: (key: string, value: unknown) => void;
}

export function useStepSettings(saved: SavedSettings): StepSettings {
  const [fields] = React.useState(() => new FieldState());
  const { values, save } = useSavedSettings(saved, fields);
  return {
    values,
    fields,
    set: (key, value) => {
      save(key, { [key]: value });
    },
  };
}
