// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether a database keeps plans: db.js does, a bare one of a test does not.
import type { PlanDb } from './plan-types';

/** Every method of PlanDb: one added there and left out here is a type error. */
const PLAN_METHODS: Record<keyof PlanDb, true> = {
  getPlanDoc: true,
  savePlanDoc: true,
  listPlanDocRevisions: true,
  listPlanEntries: true,
  insertPlanEntry: true,
  updatePlanEntry: true,
  insertPlanImport: true,
  listPlanImports: true,
  updatePlanImport: true,
  setProjectPlanStore: true,
  insertPlanLink: true,
  planTransaction: true,
};

/** Whether `db` has every method the plans call on it. */
function hasPlanTables<T extends object>(db: T): db is T & PlanDb {
  return Object.keys(PLAN_METHODS).every((name) => typeof Reflect.get(db, name) === 'function');
}

export { hasPlanTables, PLAN_METHODS };
