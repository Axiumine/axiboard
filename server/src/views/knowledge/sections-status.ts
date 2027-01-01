// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The lists of the folders of a project and of what a folder's graph does not hold (Coverage).
import { isRecord } from '@axiboard/shared/is-record';
import { indexSummary, jobActive, jobText, MODULE_KIND_TEXT, MODULE_STATE_TEXT } from '@axiboard/shared/knowledge-model';
import type { Coverage, IndexGaps, IndexSummary, Modules } from '@axiboard/shared/knowledge-model';
import { agentGraphNote, countText, folderLabel, worktreeNote } from '@axiboard/shared/knowledge-view';
import { crossLine, gapLine, graphSize, innerLine, moduleExtra } from '@axiboard/shared/knowledge-words';
import { baseName } from '@axiboard/shared/overview/paths';
import type { KnowledgeFolder, KnowledgeStatus } from '@axiboard/shared/remote/dto-review';
import { textRows } from './rows';
import type { Row, Section } from './rows';

/** The card's line: the job under way, the size of the graph, why its reading failed, or that it has none. */
function folderLine(folder: KnowledgeFolder, sum: IndexSummary | null, now: number | undefined): string {
  if (jobActive(folder.job)) return jobText(folder.job);
  if (sum) return graphSize(sum, now);
  return folder.job?.state === 'failed' ? jobText(folder.job) : 'Not indexed';
}

function folderFacts(folder: KnowledgeFolder, now?: number): string[] {
  const sum = folder.indexed && folder.index ? indexSummary(folder.index) : null;
  const named = folder.name && folder.name !== baseName(folder.path) ? `CBM name: ${folder.name}` : '';
  const inner = innerLine(folder.inner?.length);
  const facts = [folderLine(folder, sum, now), named, sum ? crossLine(sum.crossRepo) : '', sum ? gapLine(sum.gaps) : '', inner ? `${inner} (see Coverage)` : ''];
  return facts.filter(Boolean);
}

/** The folders of the project and their graphs. */
export function folderSection(status: KnowledgeStatus, now?: number): Section {
  const rows = status.folders.map((f): Row => ({ id: f.path, path: f.path, title: folderLabel(f), detail: folderFacts(f, now).join(' · ') }));
  return { id: 'folders', title: rows.length > 1 ? 'Folders' : 'Folder', rows };
}

/** What each folder is, for the code graph settings. */
export function folderNotes(folder: KnowledgeFolder): string[] {
  const own = "The project's own folder (plans, notes, tools), where its sessions start. Its graph keeps out the folders inside it that have one of their own.";
  return [folder.name ? `CBM name: ${folder.name}` : 'Not indexed yet', worktreeNote(folder), folder.mode === 'project' ? own : null].filter((line): line is string => !!line);
}

/** How each agent gets the graph; null on an engine that does not say. */
export function agentSection(status: KnowledgeStatus): Section | null {
  const agents = status.agents;
  if (!agents) return null;
  const lines = [`Claude Code: ${agentGraphNote('claude', agents.claude)}`, `Codex: ${agentGraphNote('codex', agents.codex)}`];
  if (agents.opencode !== undefined) lines.push(`OpenCode: ${agentGraphNote('opencode', agents.opencode)}`);
  return { id: 'agents', title: 'Agents', rows: textRows(lines, 'agents') };
}

function innerSection(folder: KnowledgeFolder): Section | null {
  const inner = folder.inner ?? [];
  if (!inner.length) return null;
  const note = "codebase-memory-mcp made these when an agent's session started in a subfolder. Their files are in this folder's graph already, so they only repeat it.";
  return { id: 'inner', title: 'Other graphs inside this folder', meta: String(inner.length), note, rows: inner.map((x) => ({ id: x.name, title: x.rel, path: x.path })) };
}

/** The repositories inside; a row left out and not attached carries the path to attach. */
function moduleSection(found: Modules | null): Section | null {
  if (!found || (!found.modules.length && !found.limited)) return null;
  const rows = found.modules.map((m): Row => {
    const attach = m.state === 'out' && !m.attached ? { path: m.path } : {};
    return { id: m.rel, title: m.rel, detail: `${MODULE_KIND_TEXT[m.kind]} · ${MODULE_STATE_TEXT[m.state]}${moduleExtra(m)}`, ...attach };
  });
  const about = "Submodules and repositories cloned inside this folder: in this graph, in a graph of their own, or in none when this folder's rules leave them out (attach one of those to read it).";
  const note = found.limited ? `${about} ${LIMITED}` : about;
  return { id: 'modules', title: 'Repositories inside', meta: `${found.modules.length}${found.limited ? '+' : ''}`, note, rows };
}

interface Listed {
  readonly id: string;
  readonly title: string;
  readonly items: readonly { path: string; ranges?: string | null; reason?: string | null }[];
  readonly total: number;
  readonly note?: string;
}

/** The first line of the ranges a parser could not read, as "12-40,60-61". */
const lineOf = (ranges: string | null | undefined): number => Number(ranges?.split(/[-,]/)[0] ?? 0);

/** A list of files the graph does not hold whole; the first 200. Each opens in Files at its first line. */
function fileSection({ id, title, items, total, note }: Listed): Section | null {
  if (!total) return null;
  const rows = items.slice(0, 200).map((f, i): Row => {
    const detail = [f.ranges ? `lines ${f.ranges}` : '', f.reason ?? ''].filter(Boolean).join(' · ');
    return { id: `${id}:${i}`, title: f.path, file: f.path, line: lineOf(f.ranges), ...(detail ? { detail } : {}) };
  });
  const meta = `${countText(total, items.length)} file${total === 1 ? '' : 's'}`;
  return { id, title, meta, ...(note ? { note } : {}), rows };
}

/** ".claude" in eight places is one rule: where each is, in words. */
function placesOf({ count, where }: IndexGaps['dirsByName'][number]): string {
  const named = where.map((w) => (w === '.' ? '(top)' : w));
  const rest = named.length > 30 ? ', …' : '';
  return `left out in ${count} place${count === 1 ? '' : 's'}: ${named.slice(0, 30).join(', ')}${rest}`;
}

const listedSection = (id: string, title: string, rows: Row[]): Section | null => (rows.length ? { id, title, meta: String(rows.length), rows } : null);

/** What the graph leaves out on purpose: the folders by name and the reasons, then each folder and file. */
function leftOutSections(gaps: IndexGaps): (Section | null)[] {
  const names = gaps.dirsByName.slice(0, 40).map((d, i): Row => ({ id: `names:${i}`, title: `${d.name} ${d.count}`, detail: placesOf(d) }));
  const reasons = textRows(
    gaps.reasons.map((r) => `${r.reason} ${r.count}`),
    'reasons',
  );
  const meta = `${countText(gaps.counts.notIndexed, gaps.listed.notIndexed)} files · ${countText(gaps.counts.notIndexedDirs, gaps.listed.notIndexedDirs)} folders`;
  const note = 'The same rule leaves a folder out wherever it is: the folders are counted by name.';
  const files = gaps.notIndexed.slice(0, 500).map((f, i): Row => ({ id: `files:${i}`, title: f.path, ...(f.reason ? { detail: f.reason } : {}) }));
  return [{ id: 'left-out', title: 'Left out on purpose', meta, note, rows: [...names, ...reasons] }, listedSection('left-folders', 'The folders', textRows(gaps.notIndexedDirs.slice(0, 500), 'dirs')), listedSection('left-files', 'The files', files)];
}

const PARTIAL_NOTE = "In the graph, but codebase-memory-mcp's parser could not read the lines shown: what is on them may be missing. Read those lines in the file. This is a limit of the parser, not a cut made by Axiboard.";
const WHOLE = 'Every source file was read whole. (A clean index means no recorded gap, not proof that nothing is missing.)';
const CUT = 'codebase-memory-mcp lists at most 500 rows of each list; the counts are whole. Check a file or a folder above for its own gaps.';

function gapSections(gaps: IndexGaps): (Section | null)[] {
  const named = (folder: string): string => (folder === '.' ? '(top)' : `${folder}/`);
  const folders = gaps.partialByFolder.slice(0, 16).map((x) => `${named(x.folder)} ${x.count}`);
  const partialNote = folders.length > 1 ? `${PARTIAL_NOTE} ${folders.join(' · ')}` : PARTIAL_NOTE;
  return [
    fileSection({ id: 'partial', title: 'Read in part', items: gaps.partial, total: gaps.counts.partial, note: partialNote }),
    fileSection({ id: 'unusable', title: 'Could not read', items: gaps.unusable, total: gaps.counts.unusable, note: 'The parser could not use these files: none of their code is in the graph. Read them directly.' }),
    fileSection({ id: 'skipped', title: 'Skipped', items: gaps.skipped, total: gaps.counts.skipped }),
  ];
}

function summarySections(gaps: IndexGaps): Section[] {
  const whole = !gaps.counts.partial && !gaps.counts.unusable && !gaps.counts.skipped;
  const notes = [gaps.note ?? '', gaps.truncated ? CUT : '', whole ? WHOLE : ''].filter(Boolean);
  return notes.length ? [{ id: 'summary', title: 'What the graph is missing', note: notes.join(' '), rows: [] }] : [];
}

export function coverageSections(gaps: IndexGaps, modules: Modules | null, folder: KnowledgeFolder): Section[] {
  return [...summarySections(gaps), innerSection(folder), moduleSection(modules), ...gapSections(gaps), ...leftOutSections(gaps)].filter((s): s is Section => !!s);
}

const LIMITED = 'The search stopped early (a very large folder): repositories deeper down may be missing from the list.';

/** The repositories could not be listed: why. */
export const modulesFailed = (error: string): Section => ({ id: 'modules', title: 'Repositories inside', note: error, rows: [] });

const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');

function scopeRow(scope: unknown, index: number): Row {
  const found = isRecord(scope) ? scope : {};
  const total = Number(found.total ?? 0);
  const name = textOf(found.scope) || textOf(found.requested_scope);
  return { id: `scope:${index}`, title: `${name}/`, detail: `${textOf(found.status)} · ${total} gap${total === 1 ? '' : 's'}` };
}

/** What the index says of each file and folder that was asked about. */
export function checkSection(found: Coverage): Section {
  const paths = found.paths.map((p, i): Row => ({ id: `path:${i}`, title: p.path, detail: [p.status, p.freshness, p.action?.replaceAll('_', ' ')].filter(Boolean).join(' · ') }));
  return { id: 'check', title: 'Check files', rows: [...paths, ...found.scopes.map(scopeRow)], empty: 'Nothing is said of what was asked.' };
}
