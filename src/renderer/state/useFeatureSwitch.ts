// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether a switch of Settings, Features is on, followed while the component
// lives. Off until the settings are read: a switch that is off shows nothing,
// not even for a moment. They are on unless the user turns them off.
import { useCallback, useEffect, useState } from 'react';
import { isRecord } from '../../common/unknown-values';
import type { WindowApi } from '../../common/ipc/types';
import { useIpcEvent } from './useIpcEvent';

type SettingsListener = Parameters<WindowApi['onGlobalSettingsChanged']>[0];

const isOn = (settings: unknown, key: string): boolean => !isRecord(settings) || settings[key] !== false;

export function useFeatureSwitch(key: string): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    const read = async (): Promise<void> => {
      const saved = await window.api.getSetting('global');
      if (live) setOn(isOn(saved, key));
    };
    read().catch((err: unknown) => console.error('Could not read the settings:', err));
    return () => {
      live = false;
    };
  }, [key]);
  const onChange = useCallback((listener: SettingsListener) => window.api.onGlobalSettingsChanged(listener), []);
  useIpcEvent(onChange, ({ settings, changed }) => {
    if (changed?.includes(key)) setOn(isOn(settings, key));
  });
  return on;
}
