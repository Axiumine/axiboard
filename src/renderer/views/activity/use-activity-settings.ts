// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a project turned on of the activity: read when the view shows, and again each time the main process says something changed.
import { useCallback, useEffect, useState } from 'react';
import type { ActivitySettings, ActivityUse } from '../../../../shared/src/activity-types';
import { useIpcEvent } from '../../state/useIpcEvent';
import { NOT_HERE, activityApi, answerError, errorText } from './api';

export interface ActivitySettingsLoad {
  /** The settings, or null while they load or when they could not be read. */
  settings: ActivitySettings | null;
  /** Saves one switch; resolves to why it was not saved, or null. */
  save: (use: ActivityUse, on: boolean) => Promise<string | null>;
}

export function useActivitySettings(projectId: string): ActivitySettingsLoad {
  const [settings, setSettings] = useState<ActivitySettings | null>(null);
  const [round, setRound] = useState(0);
  const api = activityApi();

  useEffect(() => {
    let live = true;
    if (typeof api?.getActivitySettings !== 'function') return undefined;
    // A failed read keeps what was shown: the settings do not blink for a moment's trouble.
    api.getActivitySettings(projectId).then(
      answer => { if (live && answerError(answer) === null) setSettings(answer as ActivitySettings); },
      () => undefined,
    );
    return () => { live = false; };
  }, [api, projectId, round]);

  useIpcEvent(api?.onActivityChanged, changed => {
    if (changed === null || changed === projectId) setRound(before => before + 1);
  });

  const save = useCallback(async (use: ActivityUse, on: boolean): Promise<string | null> => {
    if (typeof api?.saveActivitySetting !== 'function') return NOT_HERE;
    try {
      const answer = await api.saveActivitySetting(projectId, use, on);
      const error = answerError(answer);
      if (error === null) setSettings(answer as ActivitySettings);
      return error;
    } catch (cause) {
      return errorText(cause);
    }
  }, [api, projectId]);
  return { settings, save };
}
