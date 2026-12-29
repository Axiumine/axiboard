// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The lists of the folders of a project and of what a folder's graph does not hold (Coverage).
import { ago, indexSummary, jobActive, jobText, MODULE_KIND_TEXT, MODULE_STATE_TEXT } from '@axiboard/shared/knowledge-model';
import type { IndexGaps, IndexSummary, Modules } from '@axiboard/shared/knowledge-model';
import { agentGraphNote, countText, folderLabel, worktreeNote } from '@axiboard/shared/knowledge-view';
import type { KnowledgeFolder, KnowledgeStatus } from '@axiboard/shared/remote/dto-review';
import { counted, textRows } from './rows';
import type { Row, Section } from './rows';

/** What the graph says of itself: its links into other folders and what it leaves out. */
function indexFacts(sum: IndexSummary): string[] {
  const facts: string[] = [];
  const cross = sum.crossRepo;
  if (cross.status === 'ran') facts.push(`Linked with ${cross.targets.join(', ') || 'nothing'} · ${cross.edges} cross-repo calls`);
  if (sum.gaps.files || sum.gaps.partial) facts.push(`${sum.gaps.files} files left out · ${sum.gaps.partial} read in part`);
  return facts;
}

function folderFacts(folder: KnowledgeFolder, now?: number): string[] {
  const sum = folder.indexed && folder.index ? indexSummary(folder.index) : null;
  const size = sum ? `${sum.nodes.toLocaleString('en-US')} nodes · ${ago(sum.indexedAt, now)}` : 'not indexed';
  const facts = [jobActive(folder.job) ? jobText(folder.job) : size, ...(sum ? indexFacts(sum) : [])];
  const inner = folder.inner?.length ?? 0;
  if (inner) facts.push(`${counted(inner, 'other graph')} of folders inside it repeat part of this one (see Coverage)`);
  return facts;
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
    const gaps = m.state === 'in' && m.gaps ? ` · ${m.gaps} gaps flagged` : '';
    const attach = m.state === 'out' && !m.attached ? { path: m.path } : {};
    return { id: m.rel, title: m.rel, detail: `${MODULE_KIND_TEXT[m.kind]} · ${MODULE_STATE_TEXT[m.state]}${gaps}`, ...attach };
  });
  const note = "Submodules and repositories cloned inside this folder: in this graph, in a graph of their own, or in none when this folder's rules leave them out (attach one of those to read it).";
  return { id: 'modules', title: 'Repositories inside', meta: `${found.modules.length}${found.limited ? '+' : ''}`, note, rows };
}

interface Listed {
  readonly id: string;
  readonly title: string;
  readonly items: readonly { path: string; ranges?: string | null; reason?: string | null }[];
  readonly total: number;
  readonly note?: string;
}

/** A list of files the graph does not hold whole; the first 200. */
function fileSection({ id, title, items, total, note }: Listed): Section | null {
  if (!total) return null;
  const rows = items.slice(0, 200).map((f, i): Row => {
    const detail = [f.ranges ? `lines ${f.ranges}` : '', f.reason ?? ''].filter(Boolean).join(' · ');
    return { id: `${id}:${i}`, title: f.path, ...(detail ? { detail } : {}) };
  });
  const meta = `${countText(total, items.length)} file${total === 1 ? '' : 's'}`;
  return { id, title, meta, ...(note ? { note } : {}), rows };
}

function leftOutSection(gaps: IndexGaps): Section {
  const names = gaps.dirsByName.slice(0, 40).map((d) => `${d.name} ${d.count}`);
  const reasons = gaps.reasons.map((r) => `${r.reason} ${r.count}`);
  const meta = `${countText(gaps.counts.notIndexed, gaps.listed.notIndexed)} files · ${countText(gaps.counts.notIndexedDirs, gaps.listed.notIndexedDirs)} folders`;
  const note = 'The same rule leaves a folder out wherever it is: the folders are counted by name.';
  return { id: 'left-out', title: 'Left out on purpose', meta, note, rows: textRows([...names, ...reasons], 'left-out') };
}

const PARTIAL_NOTE = "In the graph, but codebase-memory-mcp's parser could not read the lines shown: what is on them may be missing. Read those lines in the file.";
const WHOLE = 'Every source file was read whole. (A clean index means no recorded gap, not proof that nothing is missing.)';

function gapSections(gaps: IndexGaps): (Section | null)[] {
  const named = (folder: string): string => (folder === '.' ? '(top)' : `${folder}/`);
  const folders = gaps.partialByFolder.slice(0, 16).map((x) => `${named(x.folder)} ${x.count}`);
  const partialNote = folders.length > 1 ? `${PARTIAL_NOTE} ${folders.join(' · ')}` : PARTIAL_NOTE;
  return [
    fileSection({ id: 'partial', title: 'Read in part', items: gaps.partial, total: gaps.counts.partial, note: partialNote }),
    fileSection({ id: 'unusable', title: 'Could not read', items: gaps.unusable, total: gaps.counts.unusable, note: 'None of their code is in the graph: read them directly.' }),
    fileSection({ id: 'skipped', title: 'Skipped', items: gaps.skipped, total: gaps.counts.skipped }),
  ];
}

export function coverageSections(gaps: IndexGaps, modules: Modules | null, folder: KnowledgeFolder): Section[] {
  const whole = !gaps.counts.partial && !gaps.counts.unusable && !gaps.counts.skipped;
  const left = leftOutSection(gaps);
  const notes = [gaps.truncated ? 'codebase-memory-mcp lists at most 500 rows of each list; the counts are whole.' : '', whole ? WHOLE : ''].filter(Boolean);
  const summary = [notes.join(' ')].filter(Boolean).map((note): Section => ({ id: 'summary', title: 'Coverage', note, rows: [] }));
  return [...summary, innerSection(folder), moduleSection(modules), ...gapSections(gaps), left].filter((s): s is Section => !!s);
}
