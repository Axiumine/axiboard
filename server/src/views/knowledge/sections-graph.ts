// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The lists of Impact, Compare and the architecture of a folder.
import { isList } from '@axiboard/shared/is-record';
import { cellText, shortName } from '@axiboard/shared/knowledge-model';
import type { Architecture, ArchitectureSection, Comparison, Impact, KnowledgeSymbol, Schema, TestImpact } from '@axiboard/shared/knowledge-model';
import { ARCH_HINTS, COLUMN_LABELS } from '@axiboard/shared/knowledge-words';
import { wrap } from './section-list';
import { counted, moreRow, symbolRow, textRows } from './rows';
import type { Row, Section } from './rows';

type Reached = Impact['impacted'][number];

/** How a dependent symbol is reached: through which symbol, and by what kind of link when it is not a call. */
function viaText({ viaName, viaEdge }: Reached): string | undefined {
  if (!viaName) return undefined;
  const kind = viaEdge && viaEdge !== 'CALLS' ? ` (${viaEdge})` : '';
  return `via ${viaName}${kind}`;
}

export function impactSections(impact: Impact): Section[] {
  const base = impact.base ? ` against ${impact.base}` : '';
  const note = `${counted(impact.changedTotal, 'file')} changed${base} · ${counted(impact.seeds, 'symbol')} in them · ${impact.impactedTotal.toLocaleString('en-US')} reached`;
  const modules = impact.modules.map((m) => `${m.module} ${m.count}`).join(' · ');
  const files = impact.changedFiles.map((file, i): Row => ({ id: `files:${i}`, title: file, file }));
  const reached = impact.impacted.map((item, i) => symbolRow(item, `impacted:${i}`, viaText(item)));
  const rows = impact.impactedCursor ? [...reached, moreRow('impacted')] : reached;
  return [
    { id: 'files', title: 'Changed files', note, rows: files, empty: 'No changed files.' },
    { id: 'impacted', title: 'What depends on them', meta: 'by steps from the change', ...(modules ? { note: modules } : {}), rows, empty: 'Nothing calls the changed symbols.' },
  ];
}

const TESTS_NOTE = 'CBM picks single tests only for the C and C++ harnesses it supports; elsewhere it says whether a change needs the tests at all.';

export function testSections(tests: TestImpact): Section[] {
  const decision = tests.decision ? `Decision: ${tests.decision}` : 'No decision';
  const all = tests.runAllReasons.length ? [`Run everything because: ${tests.runAllReasons.join('; ')}`] : [];
  const rows = textRows(
    [...all, ...tests.warnings].flatMap((line) => wrap(line, 72)),
    'warnings',
  );
  const note = `${decision} · ${tests.suites} suites · ${tests.tests} tests`;
  return [
    { id: 'tests', title: 'Tests to run', meta: 'experimental in codebase-memory-mcp', note, rows },
    { id: 'about', title: '', note: TESTS_NOTE, rows: [] },
  ];
}

/** One of the two folders compared: where it is, and the name of its graph. */
export interface Compared {
  readonly path: string;
  readonly label: string;
  readonly name: string | null;
}

/** A symbol of one graph, by the name codebase-memory-mcp knows it in that graph. */
function comparedRow(item: KnowledgeSymbol, id: string, side: Compared): Row {
  const qn = side.name ? `${side.name}.${item.qn}` : item.qn;
  return { ...symbolRow(item, id), qn, folder: side.path };
}

function edgeRow(edge: Comparison['addedEdges'][number], id: string, side: Compared): Row {
  const file = edge.fromFile ? { file: edge.fromFile } : {};
  return { id, title: `${edge.from} → ${edge.to}`, detail: edge.type ?? '', folder: side.path, ...file };
}

/** What is in one folder's graph and not in the other's; the first 300 of each. */
export function compareSections(found: Comparison, base: Compared, target: Compared): Section[] {
  const nodes = (id: string, side: Compared, items: Comparison['addedNodes']): Section => ({ id, title: `Only in ${side.label}`, meta: String(items.length), rows: items.slice(0, 300).map((item, i) => comparedRow(item, `${id}:${i}`, side)), empty: 'None' });
  const calls = (id: string, side: Compared, edges: Comparison['addedEdges']): Section => {
    const title = id === 'calls-added' ? 'Calls added' : 'Calls removed';
    return { id, title, meta: String(edges.length), rows: edges.slice(0, 300).map((edge, i) => edgeRow(edge, `${id}:${i}`, side)), empty: 'None' };
  };
  const sizes = `${base.label}: ${counted(found.base.nodes, 'node')} · ${target.label}: ${counted(found.target.nodes, 'node')}`;
  const cut = found.partial ? ' · partial: codebase-memory-mcp cut its lists short, so some symbols both have may show up as added and removed' : '';
  return [{ ...nodes('added', target, found.addedNodes), note: `${sizes}${cut}` }, nodes('removed', base, found.removedNodes), calls('calls-added', target, found.addedEdges), calls('calls-removed', base, found.removedEdges)];
}

const listed = (value: unknown): string => cellText(isList(value) ? value.join(', ') : value);

const textIn = (row: Record<string, unknown>, key: string): string => {
  const value = row[key];
  return typeof value === 'string' ? value : '';
};

type ArchRow = (row: Record<string, unknown>, id: string, columns: readonly string[]) => Row;

/** The first column, and the others with their names. */
const columnsRow: ArchRow = (row, id, columns) => {
  const [first = '', ...rest] = columns;
  const detail = rest.map((column) => `${COLUMN_LABELS[column] ?? column.replaceAll('_', ' ')} ${listed(row[column])}`).join(' · ');
  return { id, title: listed(row[first]), detail };
};

const entryRow: ArchRow = (row, id) => {
  const qn = textIn(row, 'qn');
  const file = textIn(row, 'file');
  const shown: Row = { id, title: shortName(qn) || file, detail: file };
  return qn ? { ...shown, qn } : { ...shown, file };
};

const ARCH_ROWS: Readonly<Record<string, ArchRow>> = {
  languages: (row, id) => ({ id, title: listed(row.language), detail: listed(row.files) }),
  entry_points: entryRow,
  hotspots: (row, id) => ({ id, title: shortName(row.qn), detail: `called by ${listed(row.fan_in)}`, qn: textIn(row, 'qn') }),
  clusters: (row, id) => columnsRow(row, id, ['label', 'members', 'top_nodes']),
};

/** How many rows of a part show. */
const MOST: Readonly<Record<string, number>> = { languages: 12, clusters: 20 };

function archSection(section: ArchitectureSection): Section {
  const make = ARCH_ROWS[section.id] ?? columnsRow;
  const shown = section.rows.slice(0, MOST[section.id] ?? 30).map((row, i) => make(row, `${section.id}:${i}`, section.columns));
  const left = section.rows.length - shown.length;
  const rest = left > 0 ? [{ id: `${section.id}:rest`, title: `${left.toLocaleString('en-US')} more` }] : [];
  const hint = ARCH_HINTS[section.id];
  return { id: section.id, title: section.title, ...(hint ? { meta: hint } : {}), rows: [...shown, ...rest], empty: 'None' };
}

/** The counts of node kinds and relationships have their own card. */
const IN_SCHEMA: ReadonlySet<string> = new Set(['node_labels', 'edge_types']);

/** A folder's architecture, every part codebase-memory-mcp gives of it. */
export function architectureSections(model: Architecture): Section[] {
  return model.sections.filter((section) => !IN_SCHEMA.has(section.id)).map(archSection);
}

export function schemaSection(schema: Schema): Section {
  const labels = schema.labels.map((x, i): Row => ({ id: `label:${i}`, title: x.label, detail: `${x.count.toLocaleString('en-US')} nodes` }));
  const edges = schema.edges.map((x, i): Row => ({ id: `edge:${i}`, title: x.type, detail: `${x.count.toLocaleString('en-US')} links` }));
  return { id: 'schema', title: 'What the graph holds', note: 'Kinds of nodes and links; the Query view asks about them in Cypher', rows: [...labels, ...edges] };
}

export function cycleSection(found: Architecture): Section {
  const meta = found.cyclesTotal === null ? '' : `${found.cyclesTotal.toLocaleString('en-US')} found`;
  const rows = found.cycles.slice(0, 40).map((cycle, i): Row => ({ id: `cycle:${i}`, title: `${cycle.members.map(shortName).join(' → ')} ↺`, members: cycle.members }));
  return { id: 'cycles', title: 'Call cycles', meta, rows, empty: 'No functions call each other in a circle.' };
}
