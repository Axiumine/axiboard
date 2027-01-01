// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ViewDefinition } from '../../ui/contract';
import { NotesView } from './notes-view';

export const VIEWS: readonly ViewDefinition[] = [{ id: 'updates.notes', title: 'Release notes', scope: 'app', component: NotesView, needs: 'updater-state', hidden: true }];
