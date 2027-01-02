// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The brief of a project (projects.ts): CLAUDE.md and AGENTS.md in its folder, the block Axiboard owns in them, and the
// files a new project folder is given.
//
// The brief uses absolute paths throughout, because a session may start in an
// attached folder rather than the project folder and "./plan.md" would then
// point at the wrong place.
//
// Everything Axiboard owns — the title, the project folder, the working
// rules and the attached-folder list — sits in one block between markers. It
// is rewritten whole on every sync, so a change to any of it reaches projects
// that already exist. Anything outside the markers is the user's and is never
// touched.

import fs from 'fs';
import path from 'path';
import { ENV_FILE_NAME, ENV_FILE_TEMPLATE } from '../../shared/src/env-files-model';
import { writeFileThrough } from './atomic-write';
import { BRIEF_FILES, savedBrief, writeBrief } from './brief-save';
import type { BriefRead } from './brief-save';
import { briefRules } from './brief-rules';
import { NOTE_FILE } from './project-note';
import { state } from './projects-state';
import { writeIfMissing } from './projects-fs';
import { ensureProjectEnvFile, LEGACY_ENV_FILE_NAME, migrateLegacyEnvFiles } from './projects-env';
import type { ProjectRow } from './projects-types';
import { fileText } from './text-bytes';

const MANAGED_START = '<!-- axiboard:managed -->';
const MANAGED_END = '<!-- /axiboard:managed -->';
const MANAGED_NOTE = '<!-- Managed by Axiboard: this block is replaced on update. Put your own notes outside it. -->';

function foldersSection(folderPaths: string[]): string {
  const lines = ['## Attached folders'];
  if (!folderPaths.length) {
    lines.push('No folders are attached yet. Attach the repos this project works in from the project settings in Axiboard.');
  } else {
    lines.push(
      "These attached folders are part of the project's working context. Unless the user specifies otherwise, interpret their requests—including questions, explanations, investigations, reviews, planning, and changes—in the context of these folders. Inspect the relevant attached folders to understand the request and ground your response in their contents. The project folder holds shared plans, notes, drafts, and context; it is not the full scope of the work. The first time you work in an attached folder in a session, read its own instructions (CLAUDE.md or AGENTS.md at its root) and follow them there. Once read, they hold for the rest of the session; do not re-read them before each task.",
    );
    for (const p of folderPaths) lines.push(`- ${p}`);
  }
  return lines.join('\n') + '\n';
}

/** What other modules add, after a blank line and with a line end of its own. */
function extraBlock(extra: string): string {
  if (!extra) return '';
  const text = extra.endsWith('\n') ? extra : `${extra}\n`;
  return `\n${text}`;
}

/**
 * The one block Axiboard owns: title, folder, rules, attached folders, and
 * the sections other modules add for the project (`extra`, e.g. the code graph
 * of knowledge.js).
 */
export function managedBlock(name: string, root: string, folderPaths: string[] = [], extra = ''): string {
  return `${MANAGED_START}
${MANAGED_NOTE}
# ${name.replace(/<(?=[<!])/g, '').replace(/\s+/g, ' ')}
Project folder: ${root}

${briefRules(root, NOTE_FILE)}
${foldersSection(folderPaths)}${extraBlock(extra)}${MANAGED_END}
`;
}

// Sections other modules add to a project's managed block: fn(projectId) → Markdown or ''.
const briefSections: Array<(projectId: string) => unknown> = [];

export function addBriefSection(fn: (projectId: string) => unknown): void {
  if (typeof fn === 'function') briefSections.push(fn);
}

function extraBriefSections(projectId: string): string {
  const parts: string[] = [];
  for (const fn of briefSections) {
    try {
      const text = fn(projectId);
      if (typeof text === 'string' && text.trim()) parts.push(text.trimEnd());
    } catch (err) {
      state.log.error?.('[projects] a brief section failed', err);
    }
  }
  return parts.join('\n\n');
}

/**
 * A new brief: the managed block, then whatever the template adds below it as
 * the user's own text. Without a template the managed block is the whole file.
 */
export function defaultBrief(name: string, root: string, folderPaths: string[] = [], header: string | null = null): string {
  const block = managedBlock(name, root, folderPaths);
  return header ? `${block}\n${header}` : block;
}

/**
 * Only the brief and the environment file are written up front; plan,
 * tracker, todos and memory are the agent's to create. A template's own
 * local.sh is kept.
 */
export function writeProjectFiles(root: string, name: string, folderPaths: string[], header: string | null = null): void {
  const brief = defaultBrief(name, root, folderPaths, header);
  for (const file of BRIEF_FILES) writeIfMissing(path.join(root, file), brief);
  writeIfMissing(path.join(root, ENV_FILE_NAME), ENV_FILE_TEMPLATE);
}

/**
 * Replace the managed block in one brief file. When the markers are missing —
 * the user deleted them — the block goes back at the top, where a new brief
 * puts it, and the user's own text stays below.
 */
function syncBriefFile(filePath: string, block: string): void {
  if (!fs.existsSync(filePath)) return;
  // The user's own text stays byte for byte, UTF-8 or not.
  const { text, into, bytes } = fileText(fs.readFileSync(filePath));
  const written = into(block.trimEnd());
  // Remove every complete block, not just the first. Do not let an unclosed
  // header consume a later block (or the user's notes between them).
  const done = { inserted: false };
  const replacement = (): string => {
    if (done.inserted) return '';
    done.inserted = true;
    return written + '\n';
  };
  let next = text.replace(/<!-- axiboard:managed -->(?:(?!<!-- axiboard:managed -->)[\s\S])*?<!-- \/axiboard:managed -->\r?\n?/g, replacement);
  if (!done.inserted) next = written + '\n\n' + next.trimStart();
  if (next !== text) writeFileThrough(filePath, bytes(next));
}

function writeBriefBlock(projectId: string): void {
  const project = state.db.getProject(projectId);
  if (!project) return;
  const folders = state.db.listProjectFolders(projectId);
  const block = managedBlock(
    project.name,
    project.root,
    folders.map((f) => f.path),
    extraBriefSections(projectId),
  );
  for (const file of BRIEF_FILES) {
    try {
      syncBriefFile(path.join(project.root, file), block);
    } catch (err) {
      state.log.error?.(`[projects] could not update ${file} in ${project.root}`, err);
    }
  }
}

/**
 * Keep the managed block in CLAUDE.md and AGENTS.md current — the title, the
 * project folder, the working rules and the attached-folder list. Generated
 * instructions belong only in the project root, never in attached repos. (The
 * one thing written in an attached repo is knowledge.js's block in .cbmignore,
 * and only when another folder with a graph of its own sits inside it.)
 */
export function syncProjectBrief(projectId: string): Promise<void> {
  return new Promise((resolve) => {
    writeBriefBlock(projectId);
    resolve();
  });
}

/** The rows as the database gives them: a database that is not there yet gives none. */
const projectRows = (): ProjectRow[] | undefined => state.db.listProjects();

/** Every project, or null when they could not be listed. */
function listedProjects(): ProjectRow[] | null {
  try {
    return projectRows() || [];
  } catch (err) {
    state.log.error?.('[projects] could not list projects to sync briefs', err);
    return null;
  }
}

async function syncOneProject(project: ProjectRow): Promise<void> {
  try {
    await syncProjectBrief(project.id);
  } catch (err) {
    state.log.error?.(`[projects] could not sync the brief for ${project.name}`, err);
  }
  try {
    await migrateLegacyEnvFiles(project);
  } catch (err) {
    state.log.error?.(`[projects] could not rename ${LEGACY_ENV_FILE_NAME} for ${project.name}`, err);
  }
  try {
    ensureProjectEnvFile(project);
  } catch (err) {
    state.log.error?.(`[projects] could not create ${ENV_FILE_NAME} for ${project.name}`, err);
  }
}

/**
 * Bring every project's brief up to date at startup, so an Axiboard upgrade
 * that changes the working rules reaches projects that already exist. Each
 * file is only written when its text actually changed, so this is normally a
 * no-op. A project made before preload files existed gets its
 * local.sh here; one that has it is never touched. A local.env.sh
 * (the file's old name) in the project folder or an attached folder is
 * renamed first, so what it sets keeps loading.
 */
export async function syncAllProjectBriefs(): Promise<void> {
  for (const project of listedProjects() ?? []) await syncOneProject(project);
}

/**
 * Save the brief from the project page. CLAUDE.md and AGENTS.md always carry
 * the same text in the project root. The managed folder block is re-synced, which
 * puts it back if the user deleted it. Returns the text as written.
 */
export async function saveBrief(projectId: string, content: unknown, read?: BriefRead) {
  const project = state.db.getProject(projectId);
  if (!project) return { error: 'Project not found' };
  if (typeof content !== 'string') return { error: 'Brief must be text' };
  const refused = writeBrief(project.root, content, read);
  if (refused) return refused;
  await syncProjectBrief(projectId);
  return savedBrief(project.root, read);
}
