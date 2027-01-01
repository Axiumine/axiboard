// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The reviews a project asks before a change lands. The project's menu leads to it.
import type { ViewDefinition } from '../../ui/contract';
import { LandingRulesView } from './rules-view';

export const VIEWS: readonly ViewDefinition[] = [{ hidden: true, id: 'landing.rules', title: 'Review before landing', scope: 'project', component: LandingRulesView, needs: 'get-agent-landing-settings' }];
