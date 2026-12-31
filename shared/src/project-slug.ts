// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The folder and branch name a project name makes, as New project's preview says it in every app.

function projectSlug(name: string): string {
  // The first replacement leaves no two hyphens together: one at most to take from each end.
  let slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  if (slug.length > 60) slug = slug.slice(0, 60).replace(/-$/, '');
  return slug || 'project';
}

export { projectSlug };
