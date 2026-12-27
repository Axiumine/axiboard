// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What project-sidebar-drawer.test.js and project-sidebar-drawer-groups.test.js share.

const vm = require('node:vm');
const { installProjectList } = require('../../testing/project-list-vm');

// Arrays built inside a vm context have that context's prototypes.
const plain = (value) => JSON.parse(JSON.stringify(value));

// --- "No project": the sessions outside every project ---

function others({ matches = null, archived = false, excluded = [] } = {}) {
  const at = (t) => ({ t });
  const folders = [
    { projectPath: '/w/old', sessions: [{ sessionId: 'o1', ...at(10) }] },
    {
      projectPath: '/w/app',
      sessions: [
        { sessionId: 'a1', ...at(20) },
        { sessionId: 'a2', ...at(50), projectId: 'p1' },
        { sessionId: 'a3', ...at(30) },
      ],
    },
    { projectPath: '/w/filed', sessions: [{ sessionId: 'f1', ...at(99), projectId: 'p1' }] },
  ];
  const all = [...folders, { projectPath: '/w/archive', sessions: [{ sessionId: 'z1', archived: 1, ...at(5) }] }];
  const context = vm.createContext({
    searchMatchIds: matches ? new Set(matches) : null,
    showArchived: archived,
    cachedProjects: folders,
    cachedAllProjects: all,
    projectForSession: (s) => (s.projectId ? { project: { id: s.projectId } } : null),
    sessionEventTime: (s) => s.t,
    projectsUi: { otherOpen: false, searchDrawerOverride: new Map() },
    searchExcluded: { sessions: new Set(excluded), projects: new Set() },
  });
  installProjectList(context);
  return context;
}

module.exports = { plain, others };
