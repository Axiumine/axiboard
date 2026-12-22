// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/project-env/island.ts (R14's repository page button and the Language servers section of a
// project's Settings tab), for the tests that drive a page by them (testing/page-names/README.md). The repository page
// buttons are the ones installRepoWebLinks made, so the production install runs first.
import { repoWebLinks } from '../../../../src/renderer/views/project-env/island';
import { renderProjectLanguageServers } from '../../../../src/renderer/views/project-env/project-lsp-settings';
import { pageWindow } from '../../publish';

export function installRepoWebLinks(target: Record<string, unknown> = pageWindow()): void {
  const links = repoWebLinks();
  target.repoWebLinkHtml = links.repoWebLinkHtml;
  target.bindRepoWebLinks = links.bindRepoWebLinks;
  target.placeRepoWebLink = links.placeRepoWebLink;
  target.renderProjectLanguageServers = renderProjectLanguageServers;
}
