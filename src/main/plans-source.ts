// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The plans Claude Code's plan mode writes to ~/.claude/plans, for the
// sidebar's Plans tab (main.js get-plans).
//
// A plan file is named after its session's slug (`<slug>.md`), and the session
// cache keeps every Claude session's slug (session_cache.slug, from the
// transcript). So each plan finds the session that wrote it, and through the
// session its folder and its project, by the rule the Projects tab files
// sessions with (projects.js buildProjectTree): the project a session was filed
// under, or else the project whose root holds its folder. A plan whose session
// is gone (its transcript was deleted) stays in the list, linked to nothing.
//
// No Electron and no database here, so node --test loads it.

import fs from 'fs';
import path from 'path';

/** A plan file as readPlans reads it. */
export interface Plan {
  filename: string;
  /** The plans folder of another Claude account than ~/.claude's; left out for that one. */
  dir?: string;
  title: string;
  modified: string;
  created: string;
  content: string;
}

/** A row of db.js getSlugSessions(). */
export interface SlugSession {
  slug?: string | null;
  sessionId?: string | null;
  projectPath?: string | null;
  created?: string | null;
  modified?: string | null;
  projectId?: string | number | null;
  archived?: boolean | number | null;
}

/** A project row: what the resolver needs of it. */
export interface PlanProjectRow {
  id: string | number;
  name?: string | null;
}

type FsImpl = Pick<typeof fs, 'existsSync' | 'readdirSync' | 'statSync' | 'readFileSync'>;
type ProjectForCwd = (cwd: string, rows: PlanProjectRow[]) => PlanProjectRow | null | undefined;
type ResolveProject = (sessions: SlugSession[]) => PlanProjectRow | null;

const asText = (value: unknown): string => String(value);

/** The text after `# ` on the first line with text, or the file's name without `.md`. */
export function planTitle(content: unknown, filename: unknown): string {
  const firstLine = asText(content || '')
    .split('\n')
    .find((l) => l.trim());
  return firstLine && firstLine.startsWith('# ') ? firstLine.slice(2).trim() : String(filename).replace(/\.md$/, '');
}

/**
 * Every plan in `plansDir`, newest edit first: { filename, title, modified,
 * created, content }. Each file is read once; `content` feeds the search index
 * and stays in main. `created` is the file's birth time, or its last change
 * where the file system has none (or claims a birth after the last change).
 * Claude rewrites a plan whole, so the birth time is mostly the last write:
 * linkPlans puts the start of the plan's first session in its place.
 */
export function readPlans(plansDir: string, fsImpl: FsImpl = fs): Plan[] {
  if (!fsImpl.existsSync(plansDir)) return [];
  const plans: Plan[] = [];
  for (const filename of fsImpl.readdirSync(plansDir).filter((f) => f.endsWith('.md'))) {
    try {
      const filePath = path.join(plansDir, filename);
      const stat = fsImpl.statSync(filePath);
      const content = fsImpl.readFileSync(filePath, 'utf8');
      const born = stat.birthtimeMs > 0 && stat.birthtimeMs <= stat.mtimeMs ? stat.birthtime : stat.mtime;
      plans.push({
        filename,
        title: planTitle(content, filename),
        modified: stat.mtime.toISOString(),
        created: born.toISOString(),
        content,
      });
    } catch {
      // A plan that cannot be read is left out of the list.
    }
  }
  plans.sort((a, b) => new Date(b.modified).getTime() - new Date(a.modified).getTime());
  return plans;
}

/**
 * Which project a plan's sessions (latest first) belong to: the first one filed
 * under a project that still exists, or else the project whose root holds the
 * latest session's folder. `projectForCwd` is projects.js's.
 */
export function projectResolver(projectRows: PlanProjectRow[] | null | undefined, projectForCwd?: ProjectForCwd | null): ResolveProject {
  const rows = projectRows || [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const byCwd = new Map<string, PlanProjectRow | null>();
  return (sessions) => {
    for (const s of sessions) {
      const filed = s.projectId ? byId.get(s.projectId) : undefined;
      if (filed) return filed;
    }
    const cwd = sessions[0] && sessions[0].projectPath;
    if (!cwd || typeof projectForCwd !== 'function') return null;
    const known = byCwd.get(cwd);
    if (known !== undefined) return known;
    const found = projectForCwd(cwd, rows) || null;
    byCwd.set(cwd, found);
    return found;
  };
}

/** When the earliest of a plan's sessions started (never after the plan's last edit), else the file's date. */
function firstSessionStart(sessions: SlugSession[], plan: Plan): string {
  let first: number | null = null;
  for (const s of sessions) {
    const t = Date.parse(s.created || '');
    if (Number.isFinite(t) && (first === null || t < first)) first = t;
  }
  const edited = Date.parse(plan.modified || '');
  if (first === null) return plan.created;
  return new Date(Number.isFinite(edited) ? Math.min(first, edited) : first).toISOString();
}

/** A plan's sessions, the latest first. */
function latestFirst(sessions: SlugSession[]): SlugSession[] {
  return sessions.slice().sort((a, b) => (b.modified || '').localeCompare(a.modified || ''));
}

/** What a plan says of the session that stands for it, the latest one, and of its project. */
function standingFor(sessions: SlugSession[], resolveProject: ResolveProject | null | undefined) {
  const latest = sessions[0] || null;
  const project = latest && resolveProject ? resolveProject(sessions) : null;
  return {
    sessionId: latest ? latest.sessionId : null,
    projectPath: latest ? latest.projectPath || null : null,
    projectId: project ? project.id : null,
    projectName: project ? project.name : null,
  };
}

/**
 * The plans as the renderer gets them, each with the session that wrote it.
 * `slugSessions` are db.js getSlugSessions() rows ({ slug, sessionId,
 * projectPath, created, modified, projectId, archived }); several sessions can
 * share a slug (the one that carries out an accepted plan takes it on), and the
 * latest stands for the plan. `archived` is true when every one of them is
 * archived. `created` is when the first of them started (the plan cannot be
 * older), or the file's own date without a session.
 */
export function linkPlans(plans: Plan[] | null | undefined, slugSessions: (SlugSession | null)[] | null | undefined, resolveProject?: ResolveProject | null) {
  const bySlug = new Map<string, SlugSession[]>();
  for (const row of slugSessions || []) {
    if (!row || !row.slug) continue;
    const list = bySlug.get(row.slug);
    if (list) list.push(row);
    else bySlug.set(row.slug, [row]);
  }
  return (plans || []).map((plan) => {
    const sessions = latestFirst(bySlug.get(plan.filename.replace(/\.md$/, '')) || []);
    const standing = standingFor(sessions, resolveProject);
    return {
      filename: plan.filename,
      ...(plan.dir ? { dir: plan.dir } : {}),
      title: plan.title,
      modified: plan.modified,
      created: firstSessionStart(sessions, plan),
      sessionId: standing.sessionId,
      sessionCount: sessions.length,
      projectPath: standing.projectPath,
      archived: sessions.length > 0 && sessions.every((s) => !!s.archived),
      projectId: standing.projectId,
      projectName: standing.projectName,
    };
  });
}

/**
 * Where a plan a phone asks for is. One from before the Claude accounts looks
 * for every plan in ~/.claude/plans: a plan that is not there is looked for in
 * `dirs`, the accounts' plans folders. Any other path stays as it is.
 */
export function planPathForPhone(filePath: string, dirs: readonly string[]): string {
  const name = /^~\/\.claude\/plans\/([^/\\]+\.md)$/.exec(filePath)?.[1];
  if (!name) return filePath;
  return dirs.map((dir) => path.join(dir, name)).find((file) => fs.existsSync(file)) ?? filePath;
}
