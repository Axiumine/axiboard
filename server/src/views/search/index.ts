// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ViewDefinition } from '../../ui/contract';
import { NameSearchView } from './name-view';
import { TextSearchView } from './text-view';

export const VIEWS: readonly ViewDefinition[] = [
  { id: 'search.text', title: 'Search', scope: 'project', component: TextSearchView, needs: 'search-project-files' },
  { id: 'search.files', title: 'Find file', scope: 'project', component: NameSearchView },
];
