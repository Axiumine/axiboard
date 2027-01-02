// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// issues-pick.ts — what the filters, the sidebar and the new issue page pick from: the project's labels (scoped ones
// too), the people who may be assigned, its milestones, and its issue templates (the Markdown files of
// `.gitlab/issue_templates`, read through the repository API).

import { encodeValue, validText } from '../../../shared/src/gitlab-issue-filter';
import { projectEndpoint, restGet } from './api';
import type { RestResult } from './api';
import { badRequest, labelOf, list, milestoneOf, num, obj, personOf, rec, str, summary, targetFor, text } from './issues-common';
import type { Failure, Json } from './issues-common';
import type { ProjectTarget } from './remote';

const PAGE = 100;
const MAX_TEMPLATES = 20;
const MAX_TEMPLATE_BYTES = 65536;
const TEMPLATES_DIR = '.gitlab/issue_templates';

const KINDS = ['labels', 'users', 'milestones'] as const;
type Kind = (typeof KINDS)[number];

const isKind = (value: unknown): value is Kind => (KINDS as readonly unknown[]).includes(value);

const person = (host: string, value: unknown) => {
  const found = personOf(host, value);
  return { id: found.id, login: found.login, name: found.name, avatar: found.avatar };
};

function milestoneItem(value: unknown) {
  const milestone = milestoneOf(value);
  const source = obj(value);
  return milestone && { ...milestone, description: str(source.description) };
}

/** The endpoint that lists one kind of candidates, with the words typed to narrow them. */
function endpointOf(target: ProjectTarget, kind: Kind, query: string): string {
  const search = query ? `&search=${encodeValue(query)}` : '';
  if (kind === 'labels') return projectEndpoint(target, `/labels?per_page=${PAGE}&include_ancestor_groups=true${search}`);
  if (kind === 'users') return projectEndpoint(target, `/users?per_page=${PAGE}${search}`);
  return projectEndpoint(target, `/milestones?state=active&per_page=${PAGE}&include_ancestors=true${search}`);
}

function itemsOf(target: ProjectTarget, kind: Kind, answer: Extract<RestResult<unknown>, { ok: true }>): unknown[] {
  const found = list(answer.json);
  if (kind === 'labels') return found.map(labelOf);
  if (kind === 'users') return found.map((user) => person(target.host, user));
  return found.map(milestoneItem).filter((item) => !!item);
}

function askedOf(kind: unknown, query: unknown): { kind: Kind; query: string } | Failure {
  if (!isKind(kind)) return badRequest('Only labels, users and milestones are offered');
  if (query === null || query === undefined) return { kind, query: '' };
  return validText(query) ? { kind, query: query.trim() } : badRequest('Not a search');
}

/** What the sidebar and the filters pick from: labels, people who may be assigned, active milestones. */
export async function candidates(dir: string, { remote = null, kind, query = null }: { remote?: string | null; kind?: unknown; query?: unknown } = {}) {
  const asked = askedOf(kind, query);
  if ('error' in asked) return asked;
  const { target, failure } = await targetFor(dir, remote);
  if (failure) return failure;
  const answer = await restGet(target, endpointOf(target, asked.kind, asked.query));
  if ('error' in answer) return { ...answer, ...summary(target) };
  return { ok: true as const, kind: asked.kind, items: itemsOf(target, asked.kind, answer), totalCount: answer.total ?? list(answer.json).length };
}

export interface Template {
  name: string;
  title: string;
  about: string;
  body: string;
}

const isTemplateFile = (entry: Json): boolean => entry.type === 'blob' && /\.md$/i.test(str(entry.name)) && !!str(entry.path);

/** A file's text from the repository API, which gives it in base64. */
async function fileText(target: ProjectTarget, path: string): Promise<string | null> {
  const answer = await restGet(target, projectEndpoint(target, `/repository/files/${encodeValue(path)}?ref=HEAD`));
  const file = 'error' in answer ? null : rec(answer.json);
  const content = file ? text(file.content) : null;
  if (!content || file?.encoding !== 'base64' || num(file.size) > MAX_TEMPLATE_BYTES) return null;
  return Buffer.from(content, 'base64').toString('utf8');
}

const templateName = (entry: Json): string => str(entry.name).replace(/\.md$/i, '');

/** Why the templates could not be listed; a project with none has no such folder, which is not a failure. */
const noFolder = (failure: Failure): boolean => failure.code === 'not-found';

/** The project's issue templates, read from `.gitlab/issue_templates`; a blank issue is always there too. */
export async function templates(dir: string, { remote = null }: { remote?: string | null } = {}) {
  const { target, failure } = await targetFor(dir, remote);
  if (failure) return failure;
  const tree = await restGet(target, projectEndpoint(target, `/repository/tree?path=${encodeValue(TEMPLATES_DIR)}&per_page=${PAGE}`));
  if ('error' in tree) return noFolder(tree) ? { ok: true as const, templates: [] as Template[], ...summary(target) } : { ...tree, ...summary(target) };
  const entries = list(tree.json).map(obj).filter(isTemplateFile).slice(0, MAX_TEMPLATES);
  const bodies = await Promise.all(entries.map((entry) => fileText(target, str(entry.path))));
  const found: Template[] = [];
  entries.forEach((entry, at) => {
    const body = bodies[at];
    if (typeof body === 'string') found.push({ name: templateName(entry), title: '', about: '', body });
  });
  return { ok: true as const, templates: found, ...summary(target) };
}
