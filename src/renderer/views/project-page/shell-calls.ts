// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The shell's calls to its own functions. They were page globals a script or a test could replace,
// reached by the classic script's bare calls; now each goes through `lazy` (lazy.ts): the module's
// function, looked up when the call is made. Those modules import this one, so it is given them
// (app/wire/project-page.ts). (The tests' worlds still publish them by name:
// testing/page-names/views/project-page.)
import { lazy } from './lazy';
import { shellCallModules as mods } from './page-seams';
import type * as FolderGit from './folder-git';
import type * as Overview from './overview-page';
import type * as ProjectWindow from './project-window';
import type * as Reveal from './reveal';
import type * as Routing from './routing';
import type * as TrackCard from './TrackCard';

export const own = {
  // routing.ts
  leaveWorking: lazy<typeof Routing.leaveWorking>(() => mods.routing.leaveWorking),
  showProjectOverview: lazy<typeof Routing.showProjectOverview>(() => mods.routing.showProjectOverview),
  showRememberedProjectView: lazy<typeof Routing.showRememberedProjectView>(() => mods.routing.showRememberedProjectView),
  showProjectTab: lazy<typeof Routing.showProjectTab>(() => mods.routing.showProjectTab),
  applySessionStatus: lazy<typeof Routing.applySessionStatus>(() => mods.routing.applySessionStatus),
  ensureWorkingTerminalVisible: lazy<typeof Routing.ensureWorkingTerminalVisible>(() => mods.routing.ensureWorkingTerminalVisible),
  editingInPage: lazy<typeof Routing.editingInPage>(() => mods.routing.editingInPage),
  enterWorking: lazy<typeof Routing.enterWorking>(() => mods.routing.enterWorking),
  syncWorkingHeaderHeight: lazy<typeof Routing.syncWorkingHeaderHeight>(() => mods.routing.syncWorkingHeaderHeight),
  refreshProjectViews: lazy<typeof Routing.refreshProjectViews>(() => mods.routing.refreshProjectViews),
  // overview-page.tsx
  renderOverview: lazy<typeof Overview.renderOverview>(() => mods.overview.renderOverview),
  renderOverviewBody: lazy<typeof Overview.renderOverviewBody>(() => mods.overview.renderOverviewBody),
  renderPlanMeta: lazy<typeof Overview.renderPlanMeta>(() => mods.overview.renderPlanMeta),
  // folder-git.tsx
  applyGitStatus: lazy<typeof FolderGit.applyGitStatus>(() => mods.folderGit.applyGitStatus),
  folderSettingsText: lazy<typeof FolderGit.folderSettingsText>(() => mods.folderGit.folderSettingsText),
  // project-window.ts
  switchProjectWindowTab: lazy<typeof ProjectWindow.switchProjectWindowTab>(() => mods.projectWindow.switchProjectWindowTab),
  openProjectTabWindow: lazy<typeof ProjectWindow.openProjectTabWindow>(() => mods.projectWindow.openProjectTabWindow),
  renderGitCompareWindow: lazy<typeof ProjectWindow.renderGitCompareWindow>(() => mods.projectWindow.renderGitCompareWindow),
  renderGitFileWindow: lazy<typeof ProjectWindow.renderGitFileWindow>(() => mods.projectWindow.renderGitFileWindow),
  renderGitChangesWindow: lazy<typeof ProjectWindow.renderGitChangesWindow>(() => mods.projectWindow.renderGitChangesWindow),
  // TrackCard.tsx
  cardSessionKey: lazy<typeof TrackCard.cardSessionKey>(() => mods.trackCard.cardSessionKey),
  sessionsOfTrack: lazy<typeof TrackCard.sessionsOfTrack>(() => mods.trackCard.sessionsOfTrack),
  buildCardSessionRow: lazy<typeof TrackCard.buildCardSessionRow>(() => mods.trackCard.buildCardSessionRow),
  buildTrackCard: lazy<typeof TrackCard.buildTrackCard>(() => mods.trackCard.buildTrackCard),
  // reveal.ts
  showTrackInDrawer: lazy<typeof Reveal.showTrackInDrawer>(() => mods.reveal.showTrackInDrawer),
  trackGroupIndex: lazy<typeof Reveal.trackGroupIndex>(() => mods.reveal.trackGroupIndex),
} as const;
