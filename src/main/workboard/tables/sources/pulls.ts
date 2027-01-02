// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The open issues and pull requests of a project's repositories as a table, read from GitHub by what the Git tab uses.
import type { Value } from '../../../../../shared/src/workboard/data/model';
import { fieldsOf, isRecord, messageOf } from '../../../../common/unknown-values';
import { fixed, localMoment, optionsOf, recordsOf, sourceDef, type Row, type Source, type SourceRead } from './source';

export interface PullDeps {
  /** The project's repositories. */
  folders(projectId: string): readonly { path: string }[];
  pulls(projectId: string, folder: string): Promise<unknown>;
  issues(folder: string): Promise<unknown>;
}

const MOST_FOLDERS = 5;
const ID = 'axiboard:pulls';
const KINDS = optionsOf([
  ['pull', 'Pull request', 'purple'],
  ['issue', 'Issue', 'green'],
]);
const PROPERTIES = [fixed('title', 'Title', 'title'), fixed('number', 'Number', 'number'), fixed('kind', 'Kind', 'select', KINDS), fixed('author', 'Author', 'text'), fixed('url', 'Link', 'url'), fixed('updated', 'Updated', 'date'), fixed('repo', 'Repository', 'text')];

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

function authorOf(item: Record<string, unknown>): string {
  return text(item['author']) || text(fieldsOf(item['author'])['login']);
}

function rowsOf(kind: 'pull' | 'issue', repo: string, answer: unknown): Row[] {
  const items = fieldsOf(answer)['items'];
  return (Array.isArray(items) ? (items as unknown[]) : []).filter(isRecord).map((item) => {
    const number = Number(item['number']);
    const values: Record<string, Value | undefined> = { title: text(item['title']), number, kind, author: authorOf(item), url: text(item['url']), updated: localMoment(text(item['updatedAt'])), repo };
    return { id: `${kind}-${repo}-${number}`.replace(/[^0-9A-Za-z_-]/g, '-').slice(-64), values };
  });
}

const errorOf = (answer: unknown): string => text(fieldsOf(answer)['error']);
const folderName = (folder: string): string => folder.split(/[\\/]/).at(-1) ?? folder;

async function folderRows(deps: PullDeps, projectId: string, folder: string): Promise<{ rows: Row[]; error: string }> {
  const ask = (answer: Promise<unknown>): Promise<unknown> => answer.catch((error: unknown) => ({ error: messageOf(error) }));
  const [pulls, issues] = await Promise.all([ask(deps.pulls(projectId, folder)), ask(deps.issues(folder))]);
  const repo = folderName(folder);
  return { rows: [...rowsOf('pull', repo, pulls), ...rowsOf('issue', repo, issues)], error: errorOf(pulls) || errorOf(issues) };
}

async function read(deps: PullDeps, projectId: string): Promise<SourceRead> {
  const found = await Promise.all(
    deps
      .folders(projectId)
      .slice(0, MOST_FOLDERS)
      .map(({ path }) => folderRows(deps, projectId, path)),
  );
  const notice = found.map(({ error }) => error).find(Boolean) ?? (found.length === 0 ? 'No repository in this project.' : undefined);
  const views = [{ id: 'table', name: 'Table', type: 'table', sorts: [{ property: 'updated', dir: 'desc' as const }] }];
  return { def: sourceDef(ID, PROPERTIES, views), records: recordsOf(found.flatMap(({ rows }) => rows)), ...(notice && { notice }) };
}

export const pullSource = (deps: PullDeps): Source => ({ id: ID, read: (projectId) => read(deps, projectId) });
