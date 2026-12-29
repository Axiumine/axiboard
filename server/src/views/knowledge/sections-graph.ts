// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The lists of Impact, Compare and the architecture of a folder.
import type { Architecture, Comparison, Impact, TestImpact } from '@axiboard/shared/knowledge-model';
import { shortName } from '@axiboard/shared/knowledge-model';
import { symbolRows, textRows } from './rows';
import type { Row, Section } from './rows';

export function impactSections(impact: Impact): Section[] {
  const base = impact.base ? ` against ${impact.base}` : '';
  const note = `${impact.changedTotal} files changed${base} · ${impact.seeds} symbols in them · ${impact.impactedTotal} reached`;
  const modules = impact.modules.map((m) => `${m.module} ${m.count}`).join(' · ');
  const via = symbolRows(impact.impacted, 'impacted', (_item, i) => {
    const name = impact.impacted[i]?.viaName;
    return name ? `via ${name}` : undefined;
  });
  return [
    { id: 'files', title: 'Changed files', note, rows: textRows(impact.changedFiles, 'files'), empty: 'No changed files.' },
    { id: 'impacted', title: 'What depends on them', ...(modules ? { note: modules } : {}), rows: via, empty: 'Nothing calls the changed symbols.' },
  ];
}

export function testSections(tests: TestImpact): Section[] {
  const decision = tests.decision ? `Decision: ${tests.decision}` : 'No decision';
  return [{ id: 'tests', title: 'Tests to run', meta: 'experimental', note: `${decision} · ${tests.suites} suites · ${tests.tests} tests`, rows: textRows(tests.warnings, 'warnings') }];
}

/** What is in one folder's graph and not in the other's; the first 200 of each. */
export function compareSections(found: Comparison, labels: { base: string; target: string }): Section[] {
  const nodes = (id: string, title: string, items: Comparison['addedNodes']): Section => ({ id, title, meta: String(items.length), rows: symbolRows(items.slice(0, 200), id), empty: 'None' });
  const calls = (id: string, title: string, edges: Comparison['addedEdges']): Section => ({
    id,
    title,
    meta: String(edges.length),
    rows: textRows(
      edges.slice(0, 200).map((e) => `${e.from} → ${e.to}`),
      id,
    ),
    empty: 'None',
  });
  const sections = [nodes('added', `Only in ${labels.target}`, found.addedNodes), nodes('removed', `Only in ${labels.base}`, found.removedNodes), calls('calls-added', 'Calls added', found.addedEdges), calls('calls-removed', 'Calls removed', found.removedEdges)];
  const first = sections[0] as Section;
  return found.partial ? [{ ...first, note: 'Partial: codebase-memory-mcp cut its lists short.' }, ...sections.slice(1)] : sections;
}

const rowsOf = (model: Architecture, id: string): Record<string, unknown>[] => model.sections.find((s) => s.id === id)?.rows ?? [];

const counts = (rows: Record<string, unknown>[], name: string, count: string): Row[] => rows.map((r, i) => ({ id: `${name}:${i}`, title: String(r[name]), detail: String(Number(r[count]) || 0) }));

const code = (rows: Record<string, unknown>[], prefix: string, detail: (row: Record<string, unknown>) => string): Row[] =>
  rows.slice(0, 15).map((r, i) => {
    const said = detail(r);
    return { id: `${prefix}:${i}`, title: shortName(r.qn), qn: String(r.qn), ...(said ? { detail: said } : {}) };
  });

/** A folder's architecture: its languages, the most called code, its entry points and packages. */
export function architectureSections(model: Architecture): Section[] {
  const sections: Section[] = [
    { id: 'languages', title: 'Languages', meta: 'files', rows: counts(rowsOf(model, 'languages'), 'language', 'files') },
    { id: 'hotspots', title: 'Hotspots', meta: 'the most called code', rows: code(rowsOf(model, 'hotspots'), 'hotspots', (r) => `${String(r.fan_in)} callers`) },
    { id: 'entry_points', title: 'Entry points', rows: code(rowsOf(model, 'entry_points'), 'entry', (r) => (typeof r.file === 'string' ? r.file : '')) },
    { id: 'packages', title: 'Packages', meta: 'nodes', rows: counts(rowsOf(model, 'packages'), 'name', 'nodes') },
  ];
  return sections.filter((s) => s.rows.length > 0);
}
