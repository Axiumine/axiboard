// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The templates a new project starts from (projects.ts).
//
// A template is a folder under <data dir>/templates/<kind>/ with a
// template.json ({ name, description, tracks }) and the files a new project
// starts with. Three are seeded from the app's own templates/ folder the
// first time the folder is missing; after that they are the user's to edit,
// and a new folder there is a new template with no code change. A template's
// CLAUDE.md is the top of the brief; the working rules and the folder block
// are still appended, so every project keeps the same contract.

import fs from 'fs';
import path from 'path';
import { asset } from './app-paths';
import { copyFromArchive } from './archive-copy';
import { BRIEF_FILES } from './brief-save';
import { fieldsOf, isList } from '../common/unknown-values';
import { state } from './projects-state';
import { dataDir, shown } from './projects-fs';
import { fileText } from './text-bytes';

const BUNDLED_TEMPLATES_DIR = asset('templates');
const TEMPLATE_META = 'template.json';
const TEMPLATE_KIND_RE = /^[a-z0-9][a-z0-9-]*$/;

/** Not templates of a project: the pages that sessions read (agents/guide-tool.ts) and the ready agents (agents/catalog.ts). */
const NOT_TEMPLATES: ReadonlySet<string> = new Set(['agent-guide', 'agent-catalog']);

export function templatesRoot(): string {
  return state.templatesDir || path.join(dataDir(), 'templates');
}

/** Copy the bundled templates in when the folder does not exist yet. Never overwrites. */
function seedTemplates(): void {
  const dir = templatesRoot();
  if (fs.existsSync(dir) || !fs.existsSync(BUNDLED_TEMPLATES_DIR)) return;
  try {
    copyFromArchive(BUNDLED_TEMPLATES_DIR, dir, NOT_TEMPLATES);
  } catch (err) {
    state.log.error?.(`[projects] could not seed templates into ${dir}`, err);
  }
}

interface TemplateTrack {
  name: string;
  cli: string | null;
}

export interface Template {
  kind: string;
  dir: string;
  name: string;
  description: string;
  tracks: TemplateTrack[];
}

interface TemplateMeta {
  name?: unknown;
  description?: unknown;
  tracks?: unknown;
}

function templateTracks(tracks: unknown): TemplateTrack[] {
  return (isList(tracks) ? tracks : [])
    .map((t) => fieldsOf(typeof t === 'string' ? { name: t } : t))
    .filter((t): t is { name: string; cli?: unknown } => typeof t['name'] === 'string' && !!t['name'].trim())
    .map((t) => ({ name: t.name.trim(), cli: typeof t.cli === 'string' && t.cli ? t.cli : null }));
}

function templateName(name: unknown, kind: string): string {
  return typeof name === 'string' && name.trim() ? name.trim() : kind;
}

export function readTemplate(kind: unknown): Template | null {
  if (typeof kind !== 'string' || !TEMPLATE_KIND_RE.test(kind)) return null;
  const dir = path.join(templatesRoot(), kind);
  const metaPath = path.join(dir, TEMPLATE_META);
  if (!fs.existsSync(metaPath)) return null;
  let meta: TemplateMeta;
  try {
    meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as TemplateMeta;
  } catch {
    return null;
  }
  const tracks = templateTracks(meta.tracks);
  return { kind, dir, name: templateName(meta.name, kind), description: typeof meta.description === 'string' ? meta.description : '', tracks };
}

export function listTemplates(): { dir: string; templates: Array<Omit<Template, 'dir'>> } {
  seedTemplates();
  const dir = templatesRoot();
  const templates: Array<Omit<Template, 'dir'>> = [];
  if (fs.existsSync(dir)) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const template = readTemplate(entry.name);
      if (template) templates.push({ kind: template.kind, name: template.name, description: template.description, tracks: template.tracks });
    }
  }
  templates.sort((a, b) => a.name.localeCompare(b.name));
  return { dir, templates };
}

export function renderTemplateText(text: unknown, vars: Record<string, string | undefined>, into: (value: string) => string = (value) => value): string {
  return shown(text).replace(/\{\{\s*(name|slug|root)\s*}}/g, (_m, key: string) => into(vars[key] ?? ''));
}

/** What the copy of a template into a project folder carries along. */
interface Copy {
  root: string;
  vars: Record<string, string | undefined>;
  header: string | null;
}

/** A template's own brief file: the header of the new brief, CLAUDE.md's before AGENTS.md's. */
function takeHeader(source: string, name: string, copy: Copy): void {
  if (name === 'CLAUDE.md' || (name === 'AGENTS.md' && !copy.header)) {
    // A template that is not UTF-8 is read a byte a character: the brief, new and UTF-8, keeps its accents.
    copy.header = renderTemplateText(fileText(fs.readFileSync(source)).text, copy.vars).trimEnd() + '\n';
  }
}

/** A copy of a template's Markdown file with the project's names in it; its other bytes are the template's, UTF-8 or not. */
function copyFilledIn(source: string, dest: string, vars: Record<string, string | undefined>): void {
  const { text, into, bytes } = fileText(fs.readFileSync(source));
  fs.writeFileSync(dest, bytes(renderTemplateText(text, vars, into)));
}

/** One file of a template; `rel` is the folder it is in, '' for the template's own. */
function copyTemplateFile(from: { source: string; rel: string; name: string }, copy: Copy): void {
  const { source, rel, name } = from;
  if (!rel && name === TEMPLATE_META) return;
  if (!rel && BRIEF_FILES.includes(name)) {
    takeHeader(source, name, copy);
    return;
  }
  const dest = path.join(copy.root, rel ? path.join(rel, name) : name);
  if (fs.existsSync(dest)) return;
  if (/\.md$/i.test(name)) copyFilledIn(source, dest, copy.vars);
  else fs.copyFileSync(source, dest);
}

function copyFolder(from: string, rel: string, copy: Copy): void {
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const childRel = rel ? path.join(rel, entry.name) : entry.name;
    const source = path.join(from, entry.name);
    if (entry.isDirectory()) {
      fs.mkdirSync(path.join(copy.root, childRel), { recursive: true });
      copyFolder(source, childRel, copy);
      continue;
    }
    if (entry.isFile()) copyTemplateFile({ source, rel, name: entry.name }, copy);
  }
}

/**
 * Copy a template's files into a new project folder. Markdown files have
 * {{name}}, {{slug}} and {{root}} filled in; template.json and the brief
 * files are skipped (the brief is composed separately). Returns the brief
 * header from the template's CLAUDE.md, or null.
 */
export function applyTemplate(template: { dir: string }, root: string, vars: Record<string, string | undefined>): string | null {
  const copy: Copy = { root, vars, header: null };
  copyFolder(template.dir, '', copy);
  return copy.header;
}
