// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project's plan, with its archive, as the Plan tab asks for it.
import type { ProjectPlan } from '../../../../shared/src/remote/dto';
import type { SourceReader } from '../reading';

export const planReader: SourceReader<ProjectPlan, 'now'> = {
  kind: 'now',
  events: ['project-plan-changed'],
  read: async ({ id }, { ask }) => ({ value: await ask<ProjectPlan>('get-project-plan', id, { archive: true }) }),
};
