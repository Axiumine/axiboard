// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where a new session goes (session-starts.ts): the project, the track and the
// folder, from what the agent named and where its caller is. Only folders
// Axiboard already knows.

import path from 'path';
import { isOpenProject } from '../session-control-read';
import type { ControlLiveState, Project, ProjectFolder, SessionMeta, Track } from '../session-control-types';

/** What the agent may name of the place. */
export interface PlaceArgs {
  folder?: string;
  projectId?: string;
  project?: string;
  trackId?: string;
  track?: string;
}

export type Destination = { project: Project | null | undefined; trackId: string | null; folder: string };

export interface DestinationDeps {
  db: { getMeta(id: string): SessionMeta | null | undefined };
  projects: {
    listProjects(): Project[];
    listProjectFolders(projectId: string): ProjectFolder[];
    listTracks(projectId: string): Track[];
    resolveScheduleContext(spec: { projectId: string; trackId: string | null }): { target: { projectPath: string }; error?: string };
    isInside(folder: string, parent: string): boolean;
    hasSessions(folder: string): boolean;
  };
  liveState: (id: string) => ControlLiveState | null | undefined;
  liveStates: () => ControlLiveState[];
  refuse: (message: string) => never;
}

const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
// Either may be missing: a session's folder, or a project's or track's own.
const sameFolder = (a: string | null | undefined, b: string | null | undefined): boolean => !!a && !!b && path.resolve(a) === path.resolve(b);

/**
 * The first project whose root has a folder, or null. Both are taken as they
 * are written, as everything else here: a link, which may be gone a moment
 * later, must not choose the project (as it would with projectForCwd).
 * Without links this is the project the app shows the folder's sessions in.
 */
function projectByFolder({ projects }: DestinationDeps, rows: Project[], folder: string | null | undefined): Project | null {
  if (!folder) return null;
  return rows.find((row) => projects.isInside(path.resolve(folder), path.resolve(row.root))) || null;
}

/**
 * The project and the track a session that runs, or ran, in `folder` is in.
 * Its row says it, because moving a running session changes only the row; the
 * live state keeps the old place. Without a project there, its folder says it.
 */
function placeOf(deps: DestinationDeps, id: string, folder: string | null | undefined) {
  const { projectId, trackId }: { projectId?: string | null; trackId?: string | null } = deps.db.getMeta(id) ?? deps.liveState(id) ?? {};
  const rows = deps.projects.listProjects();
  const project = rows.find((row) => row.id === projectId) || projectByFolder(deps, rows, folder);
  const track = project && deps.projects.listTracks(project.id).find((row) => row.id === trackId);
  return { project, trackId: track?.id ?? null };
}

/** A project's root and its attached folders. */
function attachedFolders({ projects }: DestinationDeps, project: Project): string[] {
  return [project.root, ...projects.listProjectFolders(project.id).map((folder) => folder.path)];
}

/** The default folder of a project and the folders of its tracks, null for those that are not set. */
function startFolders({ projects }: DestinationDeps, project: Project): (string | null | undefined)[] {
  return [project.defaultCwd, ...projects.listTracks(project.id).map((track) => track.cwd)];
}

/** Is it the project's root or an attached folder, inside one of them, or exactly one where its sessions start? */
function hasFolder(deps: DestinationDeps, project: Project, folder: string): boolean {
  return attachedFolders(deps, project).some((parent) => deps.projects.isInside(path.resolve(folder), path.resolve(parent))) || startFolders(deps, project).some((start) => sameFolder(start, folder));
}

/**
 * The folder an agent named, written as Axiboard has it: another way to
 * write it must not lead to other settings.
 */
function knownFolder(deps: DestinationDeps, given: string): string {
  const { projects, liveStates, refuse } = deps;
  if (!path.isAbsolute(given)) refuse('"folder" must be an absolute path.');
  const wanted = path.resolve(given);
  const ofProjects = projects.listProjects().flatMap((project) => [...attachedFolders(deps, project), ...startFolders(deps, project)]);
  const known = ofProjects.find((folder) => sameFolder(folder, wanted));
  if (known) return known;
  const openThere = liveStates().some((session) => session.type === 'cli' && session.projectPath === wanted);
  if (!openThere && !projects.hasSessions(wanted)) refuse(`Axiboard does not know the folder ${given}.`);
  return wanted;
}

/** The project an agent named, or the caller's. Of several with one name, the caller's or else the first. */
function chooseProject({ projects, refuse }: DestinationDeps, { projectId, project: name }: PlaceArgs, callerProject: Project | null | undefined): Project | null | undefined {
  if (projectId === undefined && name === undefined) return callerProject;
  const matches = projects
    .listProjects()
    .filter(isOpenProject)
    .filter((project) => (projectId !== undefined ? project.id === projectId : name !== undefined && sameName(project.name, name)));
  return matches.find((project) => project.id === callerProject?.id) || matches[0] || refuse(`No project named "${projectId ?? name}".`);
}

/** The id of the track an agent named in a project, or null when it named none. */
function chooseTrackId({ projects, refuse }: DestinationDeps, { trackId, track: name }: PlaceArgs, project: Project): string | null {
  if (trackId === undefined && name === undefined) return null;
  const found = projects.listTracks(project.id).find((track) => (trackId !== undefined ? track.id === trackId : name !== undefined && sameName(track.name, name)));
  return found?.id ?? refuse(`No track named "${trackId ?? name}" in ${project.name}.`);
}

interface Asking {
  args: PlaceArgs;
  own: ReturnType<typeof placeOf>;
  folder: string | null;
  /** The one rule, with or without a project named. */
  belongsTo: (project: Project, wanted: string) => boolean;
}

/** Where a session goes when the agent named a project or a track. */
function namedPlace(deps: DestinationDeps, { args, own, folder, belongsTo }: Asking): Destination {
  const { projects, refuse } = deps;
  // Named, or else the caller's: a track named without any project is refused here.
  const project = chooseProject(deps, args, own.project) ?? refuse(`No track named "${args.trackId ?? args.track}" in this project.`);
  const trackId = chooseTrackId(deps, args, project);
  if (folder && !belongsTo(project, folder)) refuse(`The folder ${args.folder} is not in ${project.name}.`);
  const { target, error } = projects.resolveScheduleContext({ projectId: project.id, trackId });
  if (error) refuse(error);
  return { project, trackId, folder: folder ?? target.projectPath };
}

/**
 * Where a new session goes, from what the agent named and where its caller is:
 * { project, trackId, folder }. A project's sessions also get its other
 * folders and its environment files (open-terminal), but the permissions come
 * from the folder they start in, so that must be a folder of the project.
 */
function destination(deps: DestinationDeps, callerId: string, callerFolder: string, args: PlaceArgs): Destination {
  const own = placeOf(deps, callerId, callerFolder);
  const folder = args.folder === undefined ? null : knownFolder(deps, args.folder);
  // A caller may have been filed in a project from anywhere: its own folder is in its project too.
  const belongsTo = (project: Project, wanted: string): boolean => hasFolder(deps, project, wanted) || (project.id === own.project?.id && sameFolder(wanted, callerFolder));
  if ([args.projectId, args.project, args.trackId, args.track].some((value) => value !== undefined)) {
    return namedPlace(deps, { args, own, folder, belongsTo });
  }
  if (!folder) return { ...own, folder: callerFolder };
  if (own.project && belongsTo(own.project, folder)) return { ...own, folder };
  const owners = deps.projects.listProjects().filter((project) => isOpenProject(project) && belongsTo(project, folder));
  return { project: owners.length === 1 ? owners[0] : null, trackId: null, folder };
}

export function createDestination(deps: DestinationDeps) {
  return {
    projectByFolder: (rows: Project[], folder: string | null | undefined) => projectByFolder(deps, rows, folder),
    placeOf: (id: string, folder: string | null | undefined) => placeOf(deps, id, folder),
    hasFolder: (project: Project, folder: string) => hasFolder(deps, project, folder),
    destination: (callerId: string, callerFolder: string, args: PlaceArgs) => destination(deps, callerId, callerFolder, args),
  };
}
