// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ViewDefinition } from '../../ui/contract';
import { LiveTerminal } from './live-terminal';

export const VIEWS: readonly ViewDefinition[] = [{ id: 'terminal.live', title: 'Terminal', scope: 'session', component: LiveTerminal, needs: 'attach-terminal' }];
