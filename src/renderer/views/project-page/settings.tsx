// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Settings tab's own functions (legacy renderSettings and what it uses): the picture a project
// is given, the "Saved" marks that flash beside a field, and the short form of a path. The tab is
// one React root on the page body (ProjectSettings.tsx), drawn again in place: each draw keeps
// the elements (the focused field too) and starts afresh what a new tree did (draw.tsx).
import { mountIsland } from '../../app/mount';
import { DrawContext } from './draw';
import { ProjectSettings } from './ProjectSettings';
import { buildCwdField } from './CwdField';
import { own as shell } from './shell-calls';
import { ui } from './shell-state';
import type { ShellProject } from './shell-state';
import { buildTrackSettingsRow } from './TrackSettingsRow';
import { own } from './tabs-calls';
import { maybeMore, more } from './tabs-page';
import { alertOnTarget } from '../../ui/overlay-target';
import { textIn } from '../../../common/unknown-values';
import { present } from '../../../common/present';

export { buildCwdField, buildTrackSettingsRow };

/** A picked image, made into the project's picture (project-icon.js). */
export async function chooseProjectIcon(project: ShellProject): Promise<void> {
  const file = await more.pickProjectIconFile();
  if (!file) return;
  let png: string;
  try {
    png = await more.makeProjectIcon(file);
  } catch (err) {
    alertOnTarget(textIn(err));
    return;
  }
  await own.saveProjectIcon(project, png);
}

/** Keep the picture, or with null go back to the initials, and draw the page again. */
export async function saveProjectIcon(project: ShellProject, png: string | null): Promise<void> {
  const result = await window.api.setProjectIcon(project.id, png);
  if (result?.error) {
    alertOnTarget(result.error);
    return;
  }
  for (const copy of more.treeCopiesOf(project.id)) {
    copy.icon = present(result, 'icon answer').project.icon;
    copy.iconUrl = present(result, 'icon answer').project.iconUrl;
  }
  shell.renderOverview();
  more.loadProjects();
}

/** The draws of the tab, for what starts afresh at each (draw.tsx). */
let draws = 0;

export function renderSettings(project: ShellProject, body: HTMLElement): void {
  draws += 1;
  mountIsland(
    body,
    <DrawContext.Provider value={draws}>
      <ProjectSettings project={project} />
    </DrawContext.Provider>,
    { sync: true },
  );
  // The editor's language servers for this project (project-lsp-settings.js).
  maybeMore.renderProjectLanguageServers(project, body.querySelector<HTMLElement>('#ws-set-lsp'), body.querySelector<HTMLButtonElement>('#ws-set-lsp-detect'));

  const flash = ui().savedFlash;
  if (flash && flash.until > Date.now()) {
    const el = flash.id ? body.querySelector<HTMLElement>('#' + CSS.escape(flash.id)) : null;
    if (el) own.showSavedFlash(el, flash.until - Date.now());
  }
}

/** Show a "Saved" mark for a moment. Remembered by id, since a save re-renders the tab. */
export function flashSaved(el: HTMLElement | null | undefined): void {
  if (!el) return;
  ui().savedFlash = { id: el.id, until: Date.now() + 1600 };
  own.showSavedFlash(el, 1600);
}

/** The mark's timer, one per element: a second flash starts the time again. */
const savedTimers = new WeakMap<Element, ReturnType<typeof setTimeout>>();

export function showSavedFlash(el: HTMLElement, ms: number): void {
  el.classList.add('on');
  clearTimeout(savedTimers.get(el));
  savedTimers.set(
    el,
    setTimeout(() => el.classList.remove('on'), ms),
  );
}

/** A path with the home folder as "~". */
export function shortPathLabel(p: string): string {
  return maybeMore.shortProjectPath(p);
}
