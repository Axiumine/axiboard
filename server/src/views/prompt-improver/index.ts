// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ViewDefinition } from '../../ui/contract';
import { ImproverFront } from './front';
import { SettingsView } from './settings-view';

export const VIEWS: readonly ViewDefinition[] = [{ id: 'prompt-improver.settings', title: 'Prompt improver', scope: 'app', component: SettingsView, needs: 'get-prompt-improver-settings', front: ImproverFront }];
