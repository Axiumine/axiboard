// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// pipeline-files.ts — the project's CI configuration: the file at a ref, with GitLab's own check of it (the lint of
// the merged configuration), and what the "Run pipeline" form needs: the branches and tags to pick, and the
// variables the file declares for the ref. A configuration kept in another project or at an address is not read
// here: the page says where it is and still shows the lint.

import * as yaml from 'js-yaml';
import { projectEndpoint, restGet } from './api';
import { arr, flag, isRef, num, queryOf, rec, str, textOrNull } from './pipelines-common';
import type { Failed } from './pipelines-common';
import { targetFor } from './pipelines-target';
import type { Target } from './api';

export interface LintResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  includes: { type: string; location: string }[];
  mergedYaml: string | null;
}

export interface CiFile {
  ok: true;
  path: string;
  ref: string;
  defaultBranch: string;
  /** The file, or null when it is not there or not readable here. */
  text: string | null;
  /** Why there is no text. */
  note: string | null;
  lint: LintResult | null;
  lintError: string | null;
}

export interface RunVariable {
  key: string;
  value: string;
  description: string;
  options: string[];
}

export interface RunForm {
  ok: true;
  defaultBranch: string;
  branches: string[];
  tags: string[];
  /** The ref the variables are the ones of. */
  ref: string;
  variables: RunVariable[];
}

const DEFAULT_CONFIG = '.gitlab-ci.yml';
const MAX_FILE_BYTES = 1024 * 1024;
const PLAIN_PATH = /^[\w./-]{1,255}$/;
const REFS_SHOWN = 30;

const textLines = (value: unknown): string[] =>
  arr(value)
    .map((item) => (typeof item === 'string' ? item : str(rec(item).message)))
    .filter(Boolean);

type ProjectInfo = { defaultBranch: string; configPath: string };

/** The project's settings the page needs: its default branch and where its CI configuration is. */
async function projectInfo(target: Target): Promise<ProjectInfo | Failed> {
  const answer = await restGet(target, projectEndpoint(target));
  if (!answer.ok) return answer;
  const p = rec(answer.json);
  return { defaultBranch: str(p.default_branch) || 'main', configPath: str(p.ci_config_path) || DEFAULT_CONFIG };
}

/** The project of `dir` (the given remote) with its settings, and the ref asked for (its default branch without one), or why not. */
async function projectAt(dir: string, remote: unknown, ref: unknown): Promise<{ target: Target; info: ProjectInfo; at: string } | Failed> {
  if (ref !== undefined && !isRef(ref)) return { error: 'Not a branch, tag or commit', code: 'bad-request' };
  const { target, failure } = await targetFor(dir, textOrNull(remote));
  if (failure) return failure;
  const info = await projectInfo(target);
  if (!('defaultBranch' in info)) return info;
  return { target, info, at: ref ?? info.defaultBranch };
}

const lintOf = (json: unknown): LintResult => {
  const l = rec(json);
  const merged = textOrNull(l.merged_yaml);
  return {
    valid: flag(l.valid),
    errors: textLines(l.errors),
    warnings: textLines(l.warnings),
    includes: arr(l.includes)
      .map(rec)
      .map((i) => ({ type: str(i.type), location: str(i.location) }))
      .filter((i) => i.location),
    mergedYaml: merged && merged.length <= MAX_FILE_BYTES ? merged : null,
  };
};

/** The text of the CI configuration at `ref`: { text } or { note } saying why not. */
async function configText(target: Target, path: string, ref: string): Promise<{ text: string; note?: undefined } | { note: string; text?: undefined }> {
  if (!PLAIN_PATH.test(path) || path.includes('..') || path.startsWith('/')) return { note: `The configuration is kept elsewhere (${path}): open it on GitLab.` };
  const answer = await restGet(target, projectEndpoint(target, `/repository/files/${encodeURIComponent(path)}?${queryOf({ ref })}`));
  if (!answer.ok) return { note: answer.code === 'not-found' ? `There is no ${path} at ${ref}.` : answer.error };
  const file = rec(answer.json);
  if ((num(file.size) ?? 0) > MAX_FILE_BYTES) return { note: 'The file is larger than the app reads.' };
  return { text: Buffer.from(str(file.content), file.encoding === 'base64' ? 'base64' : 'utf8').toString('utf8') };
}

/** GitLab's check of the configuration at `ref`. */
async function lint(target: Target, ref: string): Promise<{ lint: LintResult; lintError: null } | { lint: null; lintError: string }> {
  const answer = await restGet(target, projectEndpoint(target, `/ci/lint?${queryOf({ content_ref: ref, dry_run: 'false' })}`));
  return answer.ok ? { lint: lintOf(answer.json), lintError: null } : { lint: null, lintError: answer.error };
}

/** The CI configuration of the project at `ref` (the default branch without one), with its lint. */
export async function ciFile(dir: string, opts: unknown = {}): Promise<CiFile | Failed> {
  const { remote, ref } = rec(opts);
  const found = await projectAt(dir, remote, ref);
  if (!('target' in found)) return found;
  const { target, info, at } = found;
  const [file, checked] = await Promise.all([configText(target, info.configPath, at), lint(target, at)]);
  return { ok: true, path: info.configPath, ref: at, defaultBranch: info.defaultBranch, text: file.text ?? null, note: file.note ?? null, ...checked };
}

const names = (json: unknown): string[] =>
  arr(json)
    .map((item) => str(rec(item).name))
    .filter(Boolean);

/** The names of `kind` (branches or tags) that match `query`; none when GitLab will not say. */
async function refNames(target: Target, kind: 'branches' | 'tags', query: string): Promise<string[]> {
  const answer = await restGet(target, projectEndpoint(target, `/repository/${kind}?${queryOf({ per_page: REFS_SHOWN, search: query })}`));
  return answer.ok ? names(answer.json) : [];
}

const scalar = (value: unknown): string | null => (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value) : null);

function variableOf(key: string, raw: unknown): RunVariable {
  const plain = scalar(raw);
  if (plain !== null) return { key, value: plain, description: '', options: [] };
  const v = rec(raw);
  const options = arr(v.options)
    .map(scalar)
    .filter((option): option is string => option !== null);
  return { key, value: scalar(v.value) ?? options.at(0) ?? '', description: str(v.description), options };
}

/** The variables a CI configuration declares at its top level, as the form offers them. */
export function declaredVariables(text: string): RunVariable[] {
  let doc: unknown;
  try {
    doc = yaml.load(text, { json: true });
  } catch {
    return [];
  }
  const block = rec(rec(doc).variables);
  return Object.keys(block).map((key) => variableOf(key, block[key]));
}

/** The branches and tags to pick for a pipeline run, and the variables the file declares for the ref. */
export async function runForm(dir: string, opts: unknown = {}): Promise<RunForm | Failed> {
  const { remote, ref, query } = rec(opts);
  const found = await projectAt(dir, remote, ref);
  if (!('target' in found)) return found;
  const { target, info, at } = found;
  const search = typeof query === 'string' ? query.slice(0, 100) : '';
  const [branches, tags, file] = await Promise.all([refNames(target, 'branches', search), refNames(target, 'tags', search), configText(target, info.configPath, at)]);
  return { ok: true, defaultBranch: info.defaultBranch, branches, tags, ref: at, variables: file.text === undefined ? [] : declaredVariables(file.text) };
}
