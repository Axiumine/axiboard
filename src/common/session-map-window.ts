// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session map in a window of its own: a project window of every project, on a tab that no project has.

export const EVERY_PROJECT = '*';
export const MAP_TAB = 'map';

/** Whether a window of a project and a tab is the map's. */
export const isMapWindow = (projectId: unknown, tab: unknown): boolean => projectId === EVERY_PROJECT && tab === MAP_TAB;
