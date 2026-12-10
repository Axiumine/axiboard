// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The shell's calls to its own functions. They were page globals a script or a test could replace,
// reached by the classic script's bare calls; now each goes through `lazy` (lazy.ts): the module's
// function, looked up when the call is made, so the modules' import cycle is harmless. (The tests'
// worlds still publish them by name: testing/page-names/views/project-page.)
import { lazy } from './lazy';
import * as folderGit from './folder-git';
import * as overview from './overview-page';
import * as projectWindow from './project-window';
import * as reveal from './reveal';
import * as routing from './routing';
import * as trackCard from './TrackCard';

export const own = {
  // routing.ts
  leaveWorking: lazy<typeof routing.leaveWorking>(() => routing.leaveWorking),
  showProjectOverview: lazy<typeof routing.showProjectOverview>(() => routing.showProjectOverview),
  showRememberedProjectView: lazy<typeof routing.showRememberedProjectView>(() => routing.showRememberedProjectView),
  showProjectTab: lazy<typeof routing.showProjectTab>(() => routing.showProjectTab),
  applySessionStatus: lazy<typeof routing.applySessionStatus>(() => routing.applySessionStatus),
  ensureWorkingTerminalVisible: lazy<typeof routing.ensureWorkingTerminalVisible>(() => routing.ensureWorkingTerminalVisible),
  editingInPage: lazy<typeof routing.editingInPage>(() => routing.editingInPage),
  enterWorking: lazy<typeof routing.enterWorking>(() => routing.enterWorking),
  syncWorkingHeaderHeight: lazy<typeof routing.syncWorkingHeaderHeight>(() => routing.syncWorkingHeaderHeight),
  refreshProjectViews: lazy<typeof routing.refreshProjectViews>(() => routing.refreshProjectViews),
  // overview-page.tsx
  renderOverview: lazy<typeof overview.renderOverview>(() => overview.renderOverview),
  renderOverviewBody: lazy<typeof overview.renderOverviewBody>(() => overview.renderOverviewBody),
  renderPlanMeta: lazy<typeof overview.renderPlanMeta>(() => overview.renderPlanMeta),
  // folder-git.tsx
  applyGitStatus: lazy<typeof folderGit.applyGitStatus>(() => folderGit.applyGitStatus),
  folderModeText: lazy<typeof folderGit.folderModeText>(() => folderGit.folderModeText),
  folderSettingsText: lazy<typeof folderGit.folderSettingsText>(() => folderGit.folderSettingsText),
  // project-window.ts
  switchProjectWindowTab: lazy<typeof projectWindow.switchProjectWindowTab>(() => projectWindow.switchProjectWindowTab),
  openProjectTabWindow: lazy<typeof projectWindow.openProjectTabWindow>(() => projectWindow.openProjectTabWindow),
  renderGitCompareWindow: lazy<typeof projectWindow.renderGitCompareWindow>(() => projectWindow.renderGitCompareWindow),
  renderGitFileWindow: lazy<typeof projectWindow.renderGitFileWindow>(() => projectWindow.renderGitFileWindow),
  renderGitChangesWindow: lazy<typeof projectWindow.renderGitChangesWindow>(() => projectWindow.renderGitChangesWindow),
  // TrackCard.tsx
  cardSessionKey: lazy<typeof trackCard.cardSessionKey>(() => trackCard.cardSessionKey),
  sessionsOfTrack: lazy<typeof trackCard.sessionsOfTrack>(() => trackCard.sessionsOfTrack),
  buildCardSessionRow: lazy<typeof trackCard.buildCardSessionRow>(() => trackCard.buildCardSessionRow),
  buildTrackCard: lazy<typeof trackCard.buildTrackCard>(() => trackCard.buildTrackCard),
  // reveal.ts
  showTrackInDrawer: lazy<typeof reveal.showTrackInDrawer>(() => reveal.showTrackInDrawer),
  trackGroupIndex: lazy<typeof reveal.trackGroupIndex>(() => reveal.trackGroupIndex),
} as const;
