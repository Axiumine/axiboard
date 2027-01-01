// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ViewDefinition } from '../../ui/contract';
import { FolderSettingsView } from './folder-view';
import { LicencesView } from './licences-view';
import { SettingsView } from './settings-view';

export const VIEWS: readonly ViewDefinition[] = [
  { id: 'settings.settings', title: 'Settings', scope: 'app', component: SettingsView },
  // Opened from a folder's menu and the project's settings: the desktop has no tab for it.
  { hidden: true, id: 'settings.folder', title: 'Folder settings', scope: 'project', component: FolderSettingsView, needs: 'set-folder-settings' },
  { id: 'settings.licences', title: 'Licenses', scope: 'app', component: LicencesView },
];
