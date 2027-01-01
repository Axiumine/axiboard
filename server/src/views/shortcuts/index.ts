// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ViewDefinition } from '../../ui/contract';
import { EverydayFront } from './front';
import { ShortcutsView } from './shortcuts-view';

export const VIEWS: readonly ViewDefinition[] = [{ id: 'shortcuts.settings', title: 'Shortcuts', scope: 'app', component: ShortcutsView, front: EverydayFront }];
