// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Activity tab in the project's tab bar: there while the project shows it (the index and the tab are on), and not there when the
// project turned either off. Until the settings are read it is there: everything is on until it is turned off.
import type { ReactElement, ReactNode } from 'react';
import { useActivitySettings } from './use-activity-settings';

export const ACTIVITY_TAB_TITLE = 'What the agents did in the project: their actions and how they ended, tokens and cost, signals of what could go better';

export function ActivityTabEntry({ projectId, tab }: Readonly<{ projectId: string; tab: (name: string, className: string, title: string | undefined, children: ReactNode) => ReactElement }>): ReactElement | null {
  const { settings } = useActivitySettings(projectId);
  return settings !== null && !(settings.view && settings.index) ? null : tab('activity', 'ws-tab', ACTIVITY_TAB_TITLE, 'Activity');
}
