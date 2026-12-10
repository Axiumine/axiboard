// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the sidebar's Plans tab lists, and how: the Group, Filter and Sort
// controls over the plans main.js get-plans returns (plans-source.js links
// each one to the session that wrote it, its folder and its project).
//
//   Group:  no grouping, by project, by folder, by date.
//   Filter: project, folder, date of the last edit, and the session (archived
//           or not, or gone); the four combine.
//   Sort:   last edited, oldest first, created (when the plan's first session
//           started, plans-source.js), title A–Z.
//
// A plan no project claims goes under "No project", one whose session is gone
// under "Unknown folder" as well; both groups come last. The choices are kept
// across restarts in localStorage, like the Sessions and Files tabs' combos.
// The model is shared/src/plans-list-model.ts, which the phone app's Plans tab
// uses too; controller.ts and PlansList.tsx draw the list.

export {
  PLAN_GROUPS,
  PLAN_SORTS,
  PLAN_DATE_FILTERS,
  PLAN_SESSION_FILTERS,
  PLAN_NONE,
  PLAN_LIST_DEFAULTS,
  PLAN_LIST_STORAGE_KEYS,
  validPlanListChoice,
  loadPlanListPrefs,
  savePlanListPrefs,
  activePlanFilterCount,
  planFolderLabel,
  filterPlans,
  sortPlans,
  planDateBucket,
  groupPlans,
  planFilterChoices,
  prunePlanFilters,
  planPlaceLabel,
} from '../../../../shared/src/plans-list-model';
export type {
  Plan,
  PlanChoice,
  PlanListKind,
  PlanFilterKind,
  PlanListPrefs,
  PlanGroup,
  PlanFilterChoice,
  PlanFilterChoices,
  PlanStorage,
} from '../../../../shared/src/plans-list-model';
