// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tool with which a session shows the user something (open-in-app.ts).

import { CHANGES, choice, schema, text, type Tool } from '../tool-schema';

export const OPEN_TOOL: Tool = {
  name: 'open_in_axiboard',
  description: 'Show the user a project\'s tab, a session, or a file beside your terminal. Only while they look at your session: else nothing opens, and the answer says so.',
  inputSchema: schema({
    op: choice('What to show.', ['project_tab', 'session', 'file']),
    tab: choice('project_tab: the tab.', ['overview', 'plan', 'todos', 'files', 'git', 'settings']),
    project: text('project_tab: name or id; yours if left out.', { maxLength: 200 }),
    sessionId: text('session: which.', { maxLength: 200 }),
    path: text('file: in a project\'s folder; full, or from yours.', { maxLength: 4096 }),
    line: { type: 'integer', description: 'file: the line.', minimum: 1, maximum: Number.MAX_SAFE_INTEGER },
  }, ['op']),
  annotations: CHANGES,
};
