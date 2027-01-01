// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ViewDefinition } from '../../ui/contract';
import { SupportFront } from './front';
import { SupportView } from './support-view';

export const VIEWS: readonly ViewDefinition[] = [{ hidden: true, id: 'support.donate', title: 'Support', scope: 'app', component: SupportView, front: SupportFront }];
