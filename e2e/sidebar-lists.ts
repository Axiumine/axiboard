// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The lists of the sidebar, for the end-to-end tests: the tab each is, the button that shows it and what it fills.

export const SIDEBAR_LISTS = [
  { tab: 'agents', button: '#sidebar-tabs .sidebar-tab[data-tab="agents"]', content: '#agents-content' },
  { tab: 'memory', button: '#sidebar-tabs .sidebar-tab[data-tab="memory"]', content: '#memory-content' },
  // Plans is in Files, behind the switch over the list.
  { tab: 'plans', button: '#files-switch [data-tab="plans"]', content: '#plans-content' },
  { tab: 'projects', button: '#sidebar-tabs .sidebar-tab[data-tab="projects"]', content: '#projects-content' },
] as const;
