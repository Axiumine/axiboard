// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/knowledge/island.ts (the Node Knowledge tab's names the legacy pages called), for the
// tests that drive a page by them (testing/page-names/README.md): with the signatures they had.
import { knInstallAgents } from '../../../../src/renderer/views/knowledge/agents';
import {
  knGitMenuItems, knImpactButtonHtml, knIsAttached, knOpenFileSymbols, knOpenImpact, knOpenSearch, knProjectById, knRenderSideCard,
} from '../../../../src/renderer/views/knowledge/links';
import { knOpenLens } from '../../../../src/renderer/views/knowledge/lens';
import { renderKnowledgeTab } from '../../../../src/renderer/views/knowledge/state';
import type { KnProject } from '../../../../src/renderer/views/knowledge/state';
import { pageWindow } from '../../publish';

export function installKnowledgeIsland(target: Record<string, unknown> = pageWindow()): void {
  target.renderKnowledgeTab = (project: KnProject, body: HTMLElement) => renderKnowledgeTab(project, body);
  target.knRenderSideCard = (project: KnProject, el: HTMLElement | null | undefined) => knRenderSideCard(project, el);
  target.knIsAttached = (project: KnProject | null | undefined, folderPath: string | null | undefined) => knIsAttached(project, folderPath);
  target.knProjectById = (projectId: string) => knProjectById(projectId);
  target.knOpenImpact = (project: KnProject, folder: string, against?: string, ref?: string) => knOpenImpact(project, folder, against, ref);
  target.knOpenFileSymbols = (project: KnProject, folder: string, rel: string) => knOpenFileSymbols(project, folder, rel);
  target.knOpenSearch = (project: KnProject, folder: string, query: string) => knOpenSearch(project, folder, query);
  target.knOpenLens = (project: KnProject, folder: string, workspace?: string) => knOpenLens(project, folder, workspace);
  target.knImpactButtonHtml = () => knImpactButtonHtml();
  target.knGitMenuItems = (ctx: { projectId: string; folderPath: string }, kind: string, commit?: { hash?: string } | null) => knGitMenuItems(ctx, kind, commit);
  target.knInstallAgents = (onDone?: (result: unknown) => void) => knInstallAgents(onDone);
}
