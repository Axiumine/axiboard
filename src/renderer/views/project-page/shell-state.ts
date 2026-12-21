// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the shell's modules read of the page, each looked up when it is used (never at module load:
// the classic scripts that define them run after the islands bundle).
import { pageElement, type AppSession } from '../../app/shell/state';
import { projectsUi } from '../projects/helpers-island';
import type { PFolder, PProject, PSession, PTrack, ProjectsUi } from '../projects/types';

export type ShellProject = PProject;
export type ShellSession = PSession;
export type ShellTrack = PTrack;
export type ShellFolder = PFolder;

/** The Projects view's UI state (projects-view helpers' projectsUi), typed as the shell uses it. */
export const ui = (): ProjectsUi => projectsUi();

/** #project-viewer: the element the selected project's page is drawn in (legacy `projectViewer`); null in a page without it. */
export const projectViewerEl = (): HTMLElement | null => document.getElementById('project-viewer');

/** #main: the main area (legacy `mainEl`). */
export const mainEl = (): HTMLElement => pageElement('main');

/** A session row of the shell as the project helpers type it. */
export const asSession = (session: AppSession): PSession => session;
