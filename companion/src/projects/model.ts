// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Projects as the desktop's Projects tab shows them (public/projects-view.js
// in axiboard): grouped by state, rolled up from their sessions, with the
// same prompts for starting a session on part of the plan.

import type { Phase, PlanItem, Project, ProjectFolder, ProjectPlan, Schedule, Track } from '@axiboard/shared/remote/dto';

// The desktop's answers, in the remote contract (@axiboard/shared/remote/dto).
export type { Phase, PlanItem, Project, ProjectFolder, ProjectPlan, Schedule, Track };

// Shared with Axiboard Server: shared/src/project-groups.ts and shared/src/plan-prompts.ts.
export * from '@axiboard/shared/project-groups';
export * from '@axiboard/shared/plan-prompts';

export { dateText, defaultDate, scheduleFields, scheduleSummary, skippedStarts, type ScheduleForm } from '@axiboard/shared/schedule-form';
