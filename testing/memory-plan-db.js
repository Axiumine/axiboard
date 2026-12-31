// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An in-memory stand-in for db.ts's plan tables (src/main/plan-types.ts,
// PlanDb): same function names, same return shapes, no SQLite (db.ts needs
// Electron's ABI to load). planTransaction keeps a copy of the rows and puts
// it back when fn throws, as SQLite's rollback would. test/plans-db.test.js
// runs the same calls against the real tables.
'use strict';

const REVISIONS_KEPT = 50;

/** @typedef {import('./db-fakes').PlanRows} PlanRows */

/**
 * @param {import('./db-fakes').SharedRows} [shared]
 *   the rows another fake keeps: its projects (planStore is set on them) and its plan links
 * @returns {import('./db-fakes').MemoryPlanDb}
 */
function makeMemoryPlanDb(shared = {}) {
  const projectRows = () => (shared.projects ? shared.projects() : []);
  const linkRows = () => {
    if (shared.links) return shared.links();
    rows.links = rows.links || [];
    return rows.links;
  };
  /** @type {PlanRows} */
  const rows = {
    docs: new Map(),
    revisions: [],
    entries: [],
    imports: [],
    importId: 0,
    stores: new Map(),
  };
  /** @template T @param {T} value @returns {T} */
  const copy = (value) => /** @type {T} */ (JSON.parse(JSON.stringify(value)));
  /** @type {Record<import('./db-fakes').PlanEntryKind, number>} */
  const kindOrder = { phase: 0, item: 1, todo: 2 };
  return {
    planRows: rows,
    getPlanDoc: (projectId) => {
      const doc = rows.docs.get(projectId);
      return doc ? { ...doc } : null;
    },
    savePlanDoc: (row) => {
      rows.docs.set(row.projectId, { projectId: row.projectId, body: row.body, revision: row.revision, updatedAt: row.updatedAt ?? null, updatedBy: row.updatedBy ?? null });
      rows.revisions = rows.revisions.filter((r) => !(r.projectId === row.projectId && r.revision === row.revision));
      rows.revisions.push({ projectId: row.projectId, revision: row.revision, body: row.body, at: row.updatedAt || new Date().toISOString(), by: row.updatedBy ?? null });
      rows.revisions = rows.revisions.filter((r) => r.projectId !== row.projectId || r.revision > row.revision - REVISIONS_KEPT);
    },
    listPlanDocRevisions: (projectId, limit) =>
      rows.revisions
        .filter((r) => r.projectId === projectId)
        .sort((a, b) => b.revision - a.revision)
        .slice(0, limit)
        .map(({ revision, body, at, by }) => ({ revision, body, at, by })),
    listPlanEntries: (projectId) =>
      rows.entries
        .filter((e) => e.projectId === projectId)
        .sort((a, b) => kindOrder[a.kind] - kindOrder[b.kind] || String(a.phaseId).localeCompare(String(b.phaseId)) || a.position - b.position || a.createdAt.localeCompare(b.createdAt))
        .map((e) => ({ ...e })),
    insertPlanEntry: (row) => {
      if (rows.entries.some((e) => e.id === row.id)) throw new Error(`UNIQUE constraint failed: plan_entries.id (${row.id})`);
      rows.entries.push({ ...row, archivedAt: row.archivedAt ?? null });
    },
    updatePlanEntry: (id, patch) => {
      const row = rows.entries.find((e) => e.id === id);
      if (!row) return 0;
      /** @type {(keyof import('./db-fakes').PlanEntryPatch)[]} */
      const columns = ['text', 'done', 'position', 'phaseId', 'deletedAt', 'archivedAt', 'doneAt', 'doneBy', 'updatedAt', 'updatedBy'];
      for (const key of columns) if (key in patch) Object.assign(row, { [key]: patch[key] ?? null });
      return 1;
    },
    insertPlanImport: (row) => {
      rows.importId += 1;
      rows.imports.push({ id: rows.importId, ...row });
      return rows.importId;
    },
    listPlanImports: (projectId) => rows.imports.filter((r) => r.projectId === projectId).map((r) => ({ ...r })),
    updatePlanImport: (id, patch) => {
      const row = rows.imports.find((r) => r.id === id);
      if (!row) return 0;
      /** @type {(keyof typeof patch)[]} */
      const columns = ['kind', 'backupPath', 'revision'];
      for (const key of columns) if (key in patch) Object.assign(row, { [key]: patch[key] ?? null });
      return 1;
    },
    setProjectPlanStore: (projectId, store) => {
      rows.stores.set(projectId, store);
      const project = projectRows().find((p) => p.id === projectId);
      if (project) project.planStore = store;
    },
    insertPlanLink: (row) => {
      linkRows().push({ ...row, entryId: row.entryId ?? null });
    },
    planTransaction: (fn) => {
      const saved = copy({ docs: [...rows.docs], revisions: rows.revisions, entries: rows.entries, imports: rows.imports, importId: rows.importId, stores: [...rows.stores] });
      const projects = projectRows().map(/** @returns {[{ planStore?: unknown }, unknown]} */ (p) => [p, p.planStore]);
      const links = linkRows();
      const linkCount = links.length;
      try {
        return fn();
      } catch (err) {
        rows.docs = new Map(saved.docs);
        rows.revisions = saved.revisions;
        rows.entries = saved.entries;
        rows.imports = saved.imports;
        rows.importId = saved.importId;
        rows.stores = new Map(saved.stores);
        for (const [project, store] of projects) project.planStore = store;
        links.length = linkCount;
        throw err;
      }
    },
  };
}

module.exports = { makeMemoryPlanDb };
