// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A new session: where it can start, and what launch-session is asked.
import type { Folder, Project } from '@axiboard/shared/remote/dto';
import { shortProjectPath } from '@axiboard/shared/session-rows';
import type { Choice, ViewTarget } from '../../ui/contract';

export interface Place {
  readonly key: string;
  readonly label: string;
  readonly hint: string;
  readonly projectPath: string;
  readonly projectId?: string;
  readonly trackId?: string;
}

/** The folder the user types, or walks to. */
export const OTHER_PLACE = 'other';

const MOST_FOLDERS = 40;

function projectPlaces(projects: readonly Project[]): Place[] {
  return projects
    .filter((project) => project.status !== 'done')
    .flatMap((project) => {
      const projectPath = project.defaultCwd || project.root;
      const tracks = project.tracks.filter((track) => track.status !== 'done');
      const attached = project.folders.filter(({ path }) => path !== projectPath);
      return [
        { key: `p:${project.id}`, label: project.name, hint: 'project', projectPath, projectId: project.id },
        ...tracks.map((track) => ({ key: `t:${track.id}`, label: `${project.name} › ${track.name}`, hint: 'track', projectPath: track.cwd || projectPath, projectId: project.id, trackId: track.id })),
        ...attached.map(({ path }) => ({ key: `a:${project.id}:${path}`, label: `${project.name} › ${shortProjectPath(path)}`, hint: 'attached folder', projectPath: path, projectId: project.id })),
      ];
    });
}

/** Where a session can start: projects, their tracks and attached folders, then recent folders. */
export function placesOf(projects: readonly Project[], folders: readonly Folder[], target: ViewTarget = {}): Place[] {
  const places = projectPlaces(projects);
  const seen = new Set(places.map((place) => place.projectPath));
  for (const { projectPath } of folders) {
    if (seen.has(projectPath) || places.length > MOST_FOLDERS) continue;
    seen.add(projectPath);
    places.push({ key: `f:${projectPath}`, label: shortProjectPath(projectPath), hint: projectPath, projectPath });
  }
  const { folder } = target;
  if (!folder || places.some((place) => place.projectPath === folder && place.projectId === target.projectId)) return places;
  // The folder asked for comes first.
  return [{ key: `w:${folder}`, label: shortProjectPath(folder), hint: folder, projectPath: folder, ...(target.projectId ? { projectId: target.projectId } : {}) }, ...places];
}

/** The place picked before the user picks one: the folder asked for, else the project asked for, else the first. */
export function firstPlace(places: readonly Place[], { folder, projectId }: ViewTarget): string {
  const asked = places.find((place) => place.projectPath === folder && (!projectId || place.projectId === projectId)) ?? places.find((place) => place.projectId === projectId && !!projectId);
  return (asked ?? places[0])?.key ?? OTHER_PLACE;
}

export const placeChoices = (places: readonly Place[]): Choice[] => [...places.map((place) => ({ id: place.key, title: `${place.label} (${place.hint})` })), { id: OTHER_PLACE, title: 'Another folder…' }];

export interface NewSpec {
  readonly place: Place;
  readonly runtime: string;
  readonly options: Record<string, unknown>;
  readonly prompt: string;
  /** The line of the plan or the todos it is started on. */
  readonly planItem?: { readonly file: string; readonly itemText: string } | undefined;
}

/** What launch-session takes to start it. A plain terminal has no options, no message and no line of the plan. */
export function newSpec({ place, runtime, options, prompt, planItem }: NewSpec): Record<string, unknown> {
  const { projectPath, projectId, trackId } = place;
  const where = { mode: 'new', projectPath, runtime, ...(projectId ? { projectId } : {}), ...(trackId ? { trackId } : {}) };
  if (runtime === 'terminal') return where;
  const message = prompt.trim();
  return { ...where, options, ...(message ? { initialPrompt: message } : {}), ...(planItem && projectId ? { planItem } : {}) };
}
