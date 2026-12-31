// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which project's note shows (views/files/note-panel.tsx): the one of the place the window has in front, a project's
// page or one of its sessions. Told again at every change of place.
import { appValue, el } from '../shell/state';
import { currentPlace } from './current-place';
import { installBridge } from '../../state/bridge';
import { setNoteNavigator, showNotesOf } from '../../views/files/note-panel';
import { projectHelpers } from '../../views/projects/helpers-island';
import { selectProject } from '../../views/projects/drawers-render';
import { SELECTED_PROJECT } from '../../views/projects/ui-state';
import { withReveal } from '../../views/sidebar/reveal';

/** The elements that, shown over the main area or away from it, change the place. */
const COVERS = ['settingsViewer', 'processViewer', 'terminalArea', 'agentViewer'] as const;

function projectInFront(): string | null {
  const place = currentPlace();
  if (place?.kind === 'project') return place.project.id;
  return place?.kind === 'session' ? (projectHelpers().projectForSession(place.session)?.project.id ?? null) : null;
}

const show = (): void => {
  showNotesOf(projectInFront());
};

function follow(): void {
  let queued = false;
  // One look once everything a change does is done.
  const changed = (): void => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      show();
    });
  };
  const { state } = installBridge();
  const sources = [appValue('activeTab'), appValue('activeSessionId'), appValue('cachedProjectTreeAll'), state.sessionMap, state.signals.observe(SELECTED_PROJECT)];
  for (const source of sources) source.subscribe(changed);
  const covers = new MutationObserver(changed);
  for (const name of COVERS) covers.observe(el(name), { attributes: true, attributeFilter: ['style'] });
  setNoteNavigator((projectId) => {
    withReveal('selectProject', selectProject)(projectId);
    // A cover left over the project's page (Settings, the Task Manager) keeps the note hidden until it goes.
    show();
  });
  show();
}

export function installNoteProject(): void {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', follow, { once: true });
  else follow();
}
