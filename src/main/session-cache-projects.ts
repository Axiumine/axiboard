// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The projects of the sidebar as the session cache (session-cache.ts) has them.

import path from 'path';
import fs from 'fs';
import type { OtherCli } from '../../shared/src/other-cli';
import { sessionAgents } from './agents/links';
import { encodeProjectPath } from './encode-project-path';
import { startedFrom } from './external/client-id';
import { cache, globalSettings, harnesses } from './session-cache-state';
import type { ActiveSession, CachedRow, FolderMeta, SessionMeta } from './session-cache-state';

interface ProjectSession {
  sessionId: string;
  summary: string;
  firstPrompt: string;
  projectPath: string;
  name: string | null;
  starred: number;
  starTint: string | null;
  pinRank: number | null;
  archived: number;
  messageCount: number;
  modified: string;
  created: string;
  type?: 'terminal';
  runtime?: string;
  aiTitle?: string | null;
  slug?: string | null;
  projectId?: string | null;
  trackId?: string | null;
  formerTrackName?: string | null;
  scheduleId?: string | null;
  scheduledAt?: string | number | null;
  launchedBy?: string | null;
  squadName?: string | null;
  agentId?: string;
  agentName?: string;
  otherCli?: OtherCli;
}

export interface ProjectEntry {
  folder: string;
  projectPath: string;
  sessions: ProjectSession[];
}

type Projects = Map<string, ProjectEntry>;

/** What a listing leaves out, and what the user set of each session. */
interface Listing {
  metaMap: Map<string, SessionMeta>;
  hidden: Set<string>;
  showArchived: boolean | undefined;
}

/** A project's entry in the tree, made when it is first asked for. */
function entryOf(projects: Projects, projectPath: string): ProjectEntry {
  const entry = projects.get(projectPath) ?? { folder: encodeProjectPath(projectPath), projectPath, sessions: [] };
  projects.set(projectPath, entry);
  return entry;
}

function starredFields(meta: SessionMeta | undefined) {
  if (!meta) return { name: null, starred: 0, starTint: null, pinRank: null };
  return {
    name: meta.name || null,
    starred: meta.starred || 0,
    starTint: meta.starred ? (meta.starTint ?? null) : null,
    // Its place among its project's pinned sessions (pinned-order.js), null until a drag.
    pinRank: meta.starred ? (meta.pinRank ?? null) : null,
  };
}

// Started by a schedule (projects.js recordScheduleRun): the row shows a
// clock chip with the schedule's name and the time it fired. Launched by another session (session-control.js), by an
// app outside Axiboard, or by the user from the phone or by voice: the row shows which, and the name it has in its
// squad. The squad id and the token hash stay in the database.
const launchFields = (meta: SessionMeta | undefined) => ({
  scheduleId: meta?.scheduleId || null,
  scheduledAt: meta?.scheduledAt || null,
  ...startedFrom(meta?.launchedBy),
  squadName: meta?.squadName || null,
});

// Explicit filing into a project / track (projects.js). Null when the
// session was never filed; the tree builder then falls back to cwd.
const filedFields = (meta: SessionMeta | undefined) => ({
  projectId: meta?.projectId || null,
  trackId: meta?.trackId || null,
  formerTrackName: meta?.formerTrackName || null,
});

function cachedSession(row: CachedRow, projectPath: string, meta: SessionMeta | undefined): ProjectSession {
  return {
    sessionId: row.sessionId,
    summary: row.summary,
    firstPrompt: row.firstPrompt,
    created: row.created,
    modified: row.modified,
    messageCount: row.messageCount,
    projectPath,
    slug: row.slug || null,
    aiTitle: row.aiTitle || null,
    runtime: row.runtime || harnesses.DEFAULT_HARNESS,
    ...starredFields(meta),
    archived: meta?.archived || 0,
    ...filedFields(meta),
    ...launchFields(meta),
  };
}

// Group by projectPath, not on-disk folder name. Multiple ~/.claude/projects/<folder>/
// directories can resolve to the same projectPath (Claude Code's folder-name encoding
// scheme has changed over time, leaving legacy stragglers around), so we merge them into
// a single sidebar group to avoid duplicate-id collisions in the sidebar's render.
// Only insert a project entry once we have a session that survives the archive filter —
// otherwise folders whose sessions are all archived would appear in the sidebar as
// undismissable phantom entries.
function addCached(projects: Projects, rows: CachedRow[], { metaMap, hidden, showArchived }: Listing): void {
  const disabledHarnesses = new Set(globalSettings().disabledHarnesses || []);
  for (const row of rows) {
    if (!row.projectPath) continue;
    if (hidden.has(row.projectPath)) continue;
    // Rows written before the runtime column existed are Claude's.
    if (disabledHarnesses.has(row.runtime || harnesses.DEFAULT_HARNESS)) continue;
    const s = cachedSession(row, row.projectPath, metaMap.get(row.sessionId));
    if (!showArchived && s.archived) continue;
    entryOf(projects, row.projectPath).sessions.push(s);
  }
}

/** The names of the folders of Claude's sessions. */
function folderNames(folderMeta: Map<string, FolderMeta>): string[] {
  if (cache.indexer) return [...folderMeta.keys()].filter((folder) => !harnesses.harnessForFolder(folder).folderPrefix);
  return fs
    .readdirSync(cache.projectsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name !== '.git')
    .map((d) => d.name);
}

/** The project of a folder; one the indexer has not seen is read from disk once, and kept. */
function pathOfFolder(folderMeta: Map<string, FolderMeta>, name: string): string | null | undefined {
  let projectPath = folderMeta.get(name)?.projectPath;
  if (!projectPath && !cache.indexer) {
    const claude = harnesses.getHarness(harnesses.DEFAULT_HARNESS);
    projectPath = claude.deriveProjectPath(path.join(cache.projectsDir, name), name);
    if (projectPath) cache.db.setFolderMeta(name, projectPath, 0);
  }
  return projectPath;
}

// Include empty project directories (no sessions yet). Resolve folder→projectPath
// through cache_meta (populated by the indexer) instead of re-reading a JSONL off
// disk for every directory on every render. Fall back to deriveProjectPath only
// for folders the indexer hasn't seen yet, and backfill cache_meta so subsequent
// renders are pure DB reads.
function addEmptyProjects(projects: Projects, hidden: Set<string>): void {
  try {
    const folderMeta = cache.db.getAllFolderMeta();
    for (const name of folderNames(folderMeta)) {
      const projectPath = pathOfFolder(folderMeta, name);
      if (!projectPath) continue;
      if (hidden.has(projectPath)) continue;
      entryOf(projects, projectPath);
    }
  } catch {
    /* No folder of projects yet: there is none to add. */
  }
}

/**
 * The row of a live terminal: it has no transcript, so its name and star live only in session_meta. One of a CLI the user
 * added has that CLI's name until it is given one, as a name: a phone shows a terminal without one as "Terminal".
 */
function terminalRow(sessionId: string, session: ActiveSession, projectPath: string, meta: SessionMeta | undefined): ProjectSession {
  const starred = starredFields(meta);
  const { otherCli } = session;
  return {
    sessionId,
    summary: 'Terminal',
    firstPrompt: '',
    projectPath,
    ...starred,
    ...(otherCli && { otherCli, summary: otherCli.name, name: starred.name ?? otherCli.name }),
    archived: 0,
    messageCount: 0,
    modified: new Date(session._openedAt).toISOString(),
    created: new Date(session._openedAt).toISOString(),
    type: 'terminal',
    projectId: session.projectId || null,
    trackId: session.trackId || null,
    formerTrackName: session.formerTrackName || null,
  };
}

/** Inject active plain terminal sessions so they participate in sorting. */
function addTerminals(projects: Projects, { metaMap, hidden }: Listing): void {
  for (const [sessionId, session] of cache.activeSessions) {
    if (session.exited || !session.isPlainTerminal) continue;
    if (!session.projectPath) continue;
    if (hidden.has(session.projectPath)) continue;
    const proj = entryOf(projects, session.projectPath);
    if (proj.sessions.some((s) => s.sessionId === sessionId)) continue;
    proj.sessions.push(terminalRow(sessionId, session, session.projectPath, metaMap.get(sessionId)));
  }
}

/** The project a session still starting is listed in; null when it is not to be listed. */
function startingIn(sessionId: string, session: ActiveSession, { metaMap, hidden, showArchived }: Listing): string | null {
  if (!session.projectPath || hidden.has(session.projectPath)) return null;
  if (!showArchived && metaMap.get(sessionId)?.archived) return null;
  return session.projectPath;
}

/** Where a session still starting is filed: where it was started, else where the user filed it. */
const startingFiled = (session: ActiveSession, meta: SessionMeta | undefined) => ({
  projectId: session.projectId || meta?.projectId || null,
  trackId: session.trackId || meta?.trackId || null,
});

// What the user set already applies: a name given before the CLI wrote
// anything (session_meta), a star, an archive, the project it was filed in.
function startingSession(sessionId: string, session: ActiveSession, projectPath: string, meta: SessionMeta | undefined): ProjectSession {
  return {
    sessionId,
    summary: 'New session',
    firstPrompt: '',
    projectPath,
    runtime: session.runtime || 'claude',
    // The title the CLI shows in the terminal stands in for the transcript's.
    aiTitle: session._cliTitle || null,
    ...starredFields(meta),
    archived: meta?.archived || 0,
    messageCount: 0,
    modified: new Date(session._openedAt).toISOString(),
    created: new Date(session._openedAt).toISOString(),
    ...startingFiled(session, meta),
    ...launchFields(meta),
  };
}

// A CLI session still starting has no transcript, so no row yet. List it
// anyway: one started from the phone, or one the window lost track of in a
// reload, would otherwise be missing until the CLI writes.
function addStarting(projects: Projects, listing: Listing): void {
  const listed = new Set<string>();
  for (const proj of projects.values()) for (const s of proj.sessions) listed.add(s.sessionId);
  const seen = new Set<ActiveSession>();
  for (const [key, session] of cache.activeSessions) {
    if (session.exited || session.isPlainTerminal || seen.has(session)) continue;
    seen.add(session);
    const sessionId = session.realSessionId || key;
    if (listed.has(sessionId)) continue;
    const projectPath = startingIn(sessionId, session, listing);
    if (projectPath === null) continue;
    entryOf(projects, projectPath).sessions.push(startingSession(sessionId, session, projectPath, listing.metaMap.get(sessionId)));
    listed.add(sessionId);
  }
}

const newest = (project: ProjectEntry): string => project.sessions.at(0)?.modified || '';

function compareProjects(a: ProjectEntry, b: ProjectEntry): number {
  // Empty projects go to the bottom
  if (a.sessions.length === 0 && b.sessions.length > 0) return 1;
  if (b.sessions.length === 0 && a.sessions.length > 0) return -1;
  return new Date(newest(b)).getTime() - new Date(newest(a)).getTime();
}

/** Each project's sessions newest first, and the projects by their newest one. */
function sorted(projects: Projects): ProjectEntry[] {
  const list: ProjectEntry[] = [];
  for (const proj of projects.values()) {
    proj.sessions.sort((a, b) => new Date(b.modified).getTime() - new Date(a.modified).getTime());
    list.push(proj);
  }
  return list.sort(compareProjects);
}

/** The agent of each session that has one, on its row. */
function addAgents(projects: Projects): void {
  const agents = sessionAgents(cache.db.database);
  if (!agents.size) return;
  for (const project of projects.values()) for (const session of project.sessions) Object.assign(session, agents.get(session.sessionId));
}

/** Build projects response from cached data */
export function buildProjectsFromCache(showArchived?: boolean): ProjectEntry[] {
  const metaMap = cache.db.getAllMeta();
  const cachedRows = cache.db.getAllCached();
  const hidden = new Set(globalSettings().hiddenProjects || []);
  const listing: Listing = { metaMap, hidden, showArchived };

  const projects: Projects = new Map();
  addCached(projects, cachedRows, listing);
  addEmptyProjects(projects, hidden);
  addTerminals(projects, listing);
  addStarting(projects, listing);
  addAgents(projects);
  return sorted(projects);
}
