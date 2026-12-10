// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// R14's islands in index.html: the repository page button the legacy views draw (repoWebLinkHtml, bindRepoWebLinks,
// placeRepoWebLink), which the callers get from repoWebLinks(), and the Language servers section of a project's Settings
// tab (renderProjectLanguageServers), imported by its caller. (Their names on a test page are
// testing/page-names/views/project-env/island.ts.)
import { pageRepoWebLinks } from './repo-web-link';

let installed: ReturnType<typeof pageRepoWebLinks> | null = null;

/** The page's repository page buttons (installRepoWebLinks made them): what other modules call instead of the globals. Read when called. */
export function repoWebLinks(): ReturnType<typeof pageRepoWebLinks> {
  if (!installed) throw new ReferenceError('the repository page buttons are not installed');
  return installed;
}

export function installRepoWebLinks(): void {
  const links = pageRepoWebLinks();
  installed = links;
}
