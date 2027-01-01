// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ViewDefinition } from '../../ui/contract';
import { FirstStepsFront } from './front';
import { FirstStepsView } from './steps-view';

export const VIEWS: readonly ViewDefinition[] = [{ hidden: true, id: 'first-steps.steps', title: 'Set up Axiboard', scope: 'app', component: FirstStepsView, front: FirstStepsFront }];
