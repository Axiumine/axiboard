// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A phone changes a line of the plan by number. The file can move under it
// (a session ticks or adds something), so the phone also sends the text it
// saw there, and the change only happens if that text is still on the line.
//
// Since 1.5 the plan is in the database (plan-store.ts), and plan.md,
// plan-tracker.md and todos.md are no longer in the project folder. A phone
// may still open them by their paths (get-project-plan's planPath,
// trackerPath and todosPath, or a path in a session's text): the file methods
// below answer for them from the database, and leave every other path to the
// phone's files (remote-files.ts).

import os from 'os';
import path from 'path';

interface PlanItem {
  line: number;
  text: string;
}
interface PlanPhase {
  line: number;
  title: string;
  items: PlanItem[];
}
interface PlanData {
  plan?: { phases?: PlanPhase[] } | null;
  todos?: PlanItem[] | null;
}

/** The title or the item text at a line of the phases. */
function phaseLineText(phases: PlanPhase[], line: number): string | null {
  for (const phase of phases) {
    if (phase.line === line) return phase.title;
    const item = phase.items.find((it) => it.line === line);
    if (item) return item.text;
  }
  return null;
}

/** The item or phase text at a 0-based line of plan-tracker.md ('plan') or todos.md ('todos'). */
function planLineText(data: PlanData | null | undefined, kind: string, line: number): string | null {
  if (kind === 'todos') return (data?.todos || []).find((item) => item.line === line)?.text ?? null;
  return phaseLineText(data?.plan?.phases || [], line);
}

/** A plan file of a project whose plan is in the database (projects.js planFileAt). */
interface PlanFileRef {
  projectId: string;
  name: string;
}

type Failure = { ok: false; error: string; code?: string; version?: string };

/** What the file methods use of projects.js. */
interface PlanFileProjects {
  planFileAt(filePath: string): PlanFileRef | null;
  readPlanFile(projectId: string, name: string): Failure | { ok: true; content: string; version: string; modified: number; readOnly: boolean };
  savePlanFile(projectId: string, name: string, content: unknown, expectedVersion?: unknown): Failure | { ok: true; version: string };
}

/** The phone's file methods that a plan file's path can reach, as main.js has them. */
interface PhoneFileMethods {
  'read-project-file': (client: unknown, projectPath: string, relativePath: string) => unknown;
  'read-project-file-chunk': (client: unknown, projectPath: string, relativePath: string, offset?: number) => unknown;
  'save-project-file': (client: unknown, ...file: [projectPath: string, relativePath: string, content: string, expectedVersion?: string]) => unknown;
  'locate-file': (client: unknown, filePath: string, cwd?: string) => unknown;
}

// A phone gets a file in pieces of this size (remote-files.ts DOWNLOAD_CHUNK_BYTES).
const CHUNK_BYTES = 2 * 1024 * 1024;

/**
 * The full path a phone names: from home with "~/", as it is when absolute, else from the folder `cwd`; null when
 * there is none.
 */
function fullPathOf(filePath: unknown, cwd: unknown): string | null {
  const text = typeof filePath === 'string' ? filePath.trim() : '';
  if (text.startsWith('~/')) return path.join(os.homedir(), text.slice(2));
  if (path.isAbsolute(text)) return text;
  return typeof cwd === 'string' && path.isAbsolute(cwd) ? path.resolve(cwd, text) : null;
}

/**
 * The phone's file methods, with plan.md, plan-tracker.md and todos.md of a
 * project whose plan is in the database read (and plan.md saved) there.
 * `roots` are the folders a phone may reach: a plan file is only found from
 * one of them, as any other file.
 */
function withPlanFiles(files: PhoneFileMethods, { projects, roots }: { projects: PlanFileProjects; roots: () => string[] }): PhoneFileMethods {
  const reachable = (folder: string) => roots().some((root) => path.resolve(root) === folder);
  /** The plan file at a folder the phone may reach and a path relative to it, or null. */
  function planFile(projectPath: unknown, relativePath: unknown): PlanFileRef | null {
    if (typeof projectPath !== 'string' || typeof relativePath !== 'string' || !path.isAbsolute(projectPath)) return null;
    const folder = path.resolve(projectPath);
    if (!reachable(folder)) return null;
    return projects.planFileAt(path.resolve(folder, relativePath));
  }
  return {
    'read-project-file': (client, projectPath, relativePath) => {
      const ref = planFile(projectPath, relativePath);
      if (!ref) return files['read-project-file'](client, projectPath, relativePath);
      const file = projects.readPlanFile(ref.projectId, ref.name);
      return file.ok ? { ok: true, previewType: 'text', content: file.content, version: file.version, readOnly: file.readOnly } : file;
    },
    'read-project-file-chunk': (client, projectPath, relativePath, offset = 0) => {
      const ref = planFile(projectPath, relativePath);
      if (!ref) return files['read-project-file-chunk'](client, projectPath, relativePath, offset);
      const file = projects.readPlanFile(ref.projectId, ref.name);
      if (!file.ok) return file;
      const bytes = Buffer.from(file.content, 'utf8');
      if (!Number.isInteger(offset) || offset < 0 || offset > bytes.length) return { ok: false, error: 'The file changed on the computer' };
      return { ok: true, size: bytes.length, modified: file.modified, base64: bytes.subarray(offset, offset + CHUNK_BYTES).toString('base64') };
    },
    'save-project-file': (client, ...[projectPath, relativePath, content, expectedVersion]) => {
      const ref = planFile(projectPath, relativePath);
      if (!ref) return files['save-project-file'](client, projectPath, relativePath, content, expectedVersion);
      return projects.savePlanFile(ref.projectId, ref.name, content, expectedVersion);
    },
    'locate-file': (client, filePath, cwd) => {
      const absolute = fullPathOf(filePath, cwd);
      const ref = absolute ? projects.planFileAt(path.resolve(absolute)) : null;
      if (!absolute || !ref || !reachable(path.dirname(path.resolve(absolute)))) return files['locate-file'](client, filePath, cwd);
      return { ok: true, root: path.dirname(path.resolve(absolute)), relativePath: ref.name, type: 'file' };
    },
  };
}

export { planLineText, withPlanFiles };
export type { PlanData, PlanPhase, PlanItem, PlanFileProjects, PhoneFileMethods };
