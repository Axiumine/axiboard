// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Node Knowledge views do to a project's code graphs.
import { utf8Bytes } from '@axiboard/shared/knowledge-model';
import { ADR_MAX_BYTES } from '@axiboard/shared/knowledge-view';
import type { Params } from '@axiboard/shared/remote/contract';
import type { Link } from '../../link/link';
import { act } from '../../ui/act';
import type { FolderTarget } from './data';

export type IndexMode = 'full' | 'moderate' | 'fast';
export type SettingsPatch = Params<'set-knowledge-settings'>[1];

/** Indexes one folder, as much as the project's mode says without one. */
export async function indexFolder(link: Link, at: FolderTarget, mode?: IndexMode): Promise<void> {
  await act(link, 'knowledge-index', at.projectId, at.folder, mode ? { mode } : {});
}

export async function indexAll(link: Link, projectId: string, mode: IndexMode): Promise<void> {
  await act(link, 'knowledge-index-all', projectId, { mode });
}

export async function linkRepositories(link: Link, projectId: string): Promise<void> {
  await act(link, 'knowledge-link-cross-repo', projectId);
}

export async function deleteGraph(link: Link, at: FolderTarget): Promise<void> {
  await act(link, 'knowledge-delete-index', at.projectId, at.folder);
}

export async function deleteInnerGraph(link: Link, at: FolderTarget, name: string): Promise<void> {
  await act(link, 'knowledge-delete-inner-graph', at.projectId, at.folder, name);
}

export async function saveSettings(link: Link, projectId: string, patch: SettingsPatch): Promise<void> {
  await act(link, 'set-knowledge-settings', projectId, patch);
}

/** Records the call paths of a file of runtime traces, and says how many. The engine reads and checks the file. */
export async function importTraces(link: Link, at: FolderTarget, file: string): Promise<string> {
  const answer = await link.computer('knowledge-import-traces-file', file, at.projectId, at.folder, null);
  if (answer.error) throw new Error(answer.error);
  const skipped = answer.skipped ? ` (${answer.skipped.toLocaleString('en-US')} left out: not two names, or not a path)` : '';
  const paths = answer.sent === 1 ? 'path' : 'paths';
  return `Recorded ${answer.sent.toLocaleString('en-US')} call ${paths} as "${answer.label}"${skipped}. Names codebase-memory-mcp could not find in the graph are dropped.`;
}

export async function attachFolder(link: Link, projectId: string, path: string): Promise<void> {
  await act(link, 'attach-project-folder', projectId, { path, mode: 'in-place' });
}

/** Why a decision record cannot be saved; null when it can. */
export function adrTooLong(content: string): string | null {
  const bytes = utf8Bytes(content);
  return bytes > ADR_MAX_BYTES ? `${bytes.toLocaleString('en-US')} / ${ADR_MAX_BYTES.toLocaleString('en-US')} bytes: too long` : null;
}

export async function saveAdr(link: Link, at: FolderTarget, content: string): Promise<void> {
  const tooLong = adrTooLong(content);
  if (tooLong) throw new Error(tooLong);
  await act(link, 'knowledge-adr', at.projectId, at.folder, { mode: 'update', content });
}

export const IGNORE_FILE = '.cbmignore';

/** The folder's ignore rules, made empty first when it has none. Answers the file to open in the editor. */
export async function ensureIgnoreFile(link: Link, folder: string): Promise<string> {
  const there = await act(link, 'read-project-file', folder, IGNORE_FILE).then(
    () => true,
    () => false,
  );
  if (!there) await act(link, 'create-project-entry', folder, '', IGNORE_FILE, 'file');
  return IGNORE_FILE;
}

export type Asked = { kind: 'explore'; question: string } | { kind: 'review'; change: string; baseBranch: string };

/** Where the session of "Ask an agent" starts, and on which CLI. */
export interface Launch {
  readonly projectId: string;
  readonly projectPath: string;
  readonly runtime: string;
}

const promptOf = (answer: unknown): string => (typeof answer === 'object' && answer !== null && 'text' in answer && typeof answer.text === 'string' ? answer.text : '');

const sessionOf = (answer: unknown): string => (typeof answer === 'object' && answer !== null && 'sessionId' in answer && typeof answer.sessionId === 'string' ? answer.sessionId : '');

const promptArgs = (asked: Asked): Params<'knowledge-prompt'>[3] => (asked.kind === 'review' ? { change: asked.change.trim(), base_branch: asked.baseBranch.trim() } : { question: asked.question.trim() });

/** Starts a session on codebase-memory-mcp's prompt for the folder's graph; answers its id. */
export async function askAgent(link: Link, folder: string, asked: Asked, launch: Launch): Promise<string> {
  if (asked.kind === 'explore' && !asked.question.trim()) throw new Error('Write the question first');
  const name = asked.kind === 'review' ? 'review_change_impact' : 'explore_codebase';
  const prompt = promptOf(await act(link, 'knowledge-prompt', launch.projectId, folder, name, promptArgs(asked)));
  const target = { projectPath: launch.projectPath, projectId: launch.projectId, trackId: null };
  const sessionId = prompt ? sessionOf(await act(link, 'launch-session', { mode: 'new', ...target, runtime: launch.runtime, initialPrompt: prompt })) : '';
  if (!sessionId) throw new Error('Could not start the session');
  return sessionId;
}
