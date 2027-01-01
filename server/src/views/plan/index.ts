// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ViewDefinition } from '../../ui/contract';
import { PlanFront } from './notes';
import { PlanView, TodosView } from './plan-view';
import { PlansView } from './plans-view';

export const VIEWS: readonly ViewDefinition[] = [
  { id: 'plan.plan', title: 'Plan', scope: 'project', component: PlanView, needs: 'get-project-plan', front: PlanFront },
  { id: 'plan.todos', title: 'Todos', scope: 'project', component: TodosView, needs: 'get-project-plan' },
  { id: 'plan.plans', title: 'Plans', scope: 'app', component: PlansView, needs: 'get-plans' },
];
