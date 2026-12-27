// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// merge-request-candidates.ts — what the view's pickers choose from: the project's labels, the users who may be
// assigned, its milestones and branches, and the merge request templates of the repository (.gitlab/merge_request_templates)
// with the text of one. Each answers `{ ok, kind, items }` or `{ error, code }`.

import { encode, isPlain } from './merge-request-filters';
import { projectEndpoint, restGet } from './api';
import type { Target } from './api';
import { baseOf, labelOf, milestoneOf, personOf } from './merge-request-shapes';
import { targetFor, targetSummary } from './mr-target';
import { bool, dig, rows, str } from '../gql-read';
import type { Node } from '../gql-read';
import { isBranchName } from '../pull-request-edits';
import { present } from '../../common/present';
import { narrowed } from '../../common/narrow';

const TEMPLATES_DIR = '.gitlab/merge_request_templates';
const PICK_SIZE = 50;

const KINDS = ['labels', 'users', 'milestones', 'branches', 'templates', 'template'] as const;
type Kind = (typeof KINDS)[number];

export interface CandidateOptions {
  remote?: string | null;
  kind?: unknown;
  query?: unknown;
  path?: unknown;
  ref?: unknown;
}

interface Searchable {
  endpoint: (query: string) => string;
  item: (node: Node, base: string) => unknown;
}

const withQuery = (path: string, param: string, query: string): string => (query ? `${path}&${param}=${encode(query)}` : path);

/** The pickers fed by a list the project keeps; each takes a search word. */
const LISTS: Partial<Record<Kind, Searchable>> = {
  labels: {
    endpoint: (query) => withQuery(`/labels?per_page=${PICK_SIZE}&include_ancestor_groups=true`, 'search', query),
    item: (node) => labelOf(node),
  },
  users: {
    endpoint: (query) => withQuery(`/members/all?per_page=${PICK_SIZE}`, 'query', query),
    item: (node, base) => personOf(node, base),
  },
  milestones: {
    endpoint: (query) => withQuery(`/milestones?state=active&per_page=${PICK_SIZE}&include_ancestors=true`, 'search', query),
    item: (node) => milestoneOf(node),
  },
  branches: {
    endpoint: (query) => withQuery(`/repository/branches?per_page=${PICK_SIZE}`, 'search', query),
    item: (node) => ({ name: str(node.name), default: bool(node.default), protected: bool(node.protected) }),
  },
};

async function readList(target: Target, spec: Searchable, kind: Kind, query: string) {
  const answer = await restGet(target, projectEndpoint(target, spec.endpoint(query)));
  if ('error' in answer) return answer;
  const base = baseOf(target.host);
  const items = rows(answer.json)
    .map((node) => spec.item(node, base))
    .filter((item) => item !== null);
  return { ok: true as const, kind, items, more: answer.nextPage !== null };
}

/** The templates of the repository: the `.md` files of its templates folder, and the branch they were read on. */
async function readTemplates(target: Target) {
  const project = await restGet(target, projectEndpoint(target));
  if ('error' in project) return project;
  const ref = str(dig(project.json, 'default_branch'));
  const onRef = ref ? `&ref=${encode(ref)}` : '';
  const tree = await restGet(target, projectEndpoint(target, `/repository/tree?path=${encode(TEMPLATES_DIR)}&per_page=100${onRef}`));
  // No folder (or no repository yet): there are no templates.
  if ('error' in tree) return tree.code === 'not-found' ? { ok: true as const, kind: 'templates' as const, items: [], ref } : tree;
  const items = rows(tree.json)
    .filter((node) => node.type === 'blob' && str(node.name).endsWith('.md'))
    .map((node) => ({ name: str(node.name).slice(0, -'.md'.length), path: str(node.path) }));
  return { ok: true as const, kind: 'templates' as const, items, ref };
}

/** The text of a template file. GitLab sends the content in base64. */
async function readTemplate(target: Target, path: string, ref: string) {
  const answer = await restGet(target, projectEndpoint(target, `/repository/files/${encode(path)}?ref=${encode(ref)}`));
  if ('error' in answer) return answer;
  const content = str(dig(answer.json, 'content'));
  return { ok: true as const, kind: 'template' as const, text: Buffer.from(content, 'base64').toString('utf8') };
}

const isTemplatePath = (value: unknown): value is string => isPlain(value, 255) && value.startsWith(`${TEMPLATES_DIR}/`) && !value.includes('..');

const isKind = (value: unknown): value is Kind => (KINDS as readonly unknown[]).includes(value);

/** What is wrong with a request, in words, or null. */
function refusal(opts: CandidateOptions): { error: string; code: string } | null {
  const bad = (error: string) => ({ error, code: 'bad-request' });
  if (!isKind(opts.kind)) return bad('Not something to choose from');
  const query = opts.query ?? '';
  if (typeof query !== 'string' || (query !== '' && !isPlain(query, 100))) return bad('Not a search');
  if (opts.kind === 'template' && !(isTemplatePath(opts.path) && isBranchName(opts.ref))) return bad('Not a template');
  return null;
}

/** One picker's choices (kind: labels, users, milestones, branches), the templates, or the text of one template. */
export async function candidates(dir: string, opts: CandidateOptions = {}) {
  const refused = refusal(opts);
  if (refused) return refused;
  const found = await targetFor(dir, opts.remote ?? null);
  if (found.failure) return found.failure;
  const { target } = found;
  const query = typeof opts.query === 'string' ? opts.query : '';
  const answer = await pick(narrowed(opts.kind, isKind, 'something to choose from'), target, query, opts);
  return { ...answer, ...targetSummary(target) };
}

function pick(kind: Kind, target: Target, query: string, opts: CandidateOptions) {
  if (kind === 'templates') return readTemplates(target);
  if (kind === 'template') return readTemplate(target, String(opts.path), String(opts.ref));
  return readList(target, present(LISTS[kind], 'list of these'), kind, query);
}
