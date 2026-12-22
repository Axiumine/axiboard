// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Test double (R23e) of src/renderer/views/project-page/shell-calls.ts as it was before R23: the page's
// functions and state looked up on window by their names when used, so the classic test bundles
// (testing/forward-globals.js REPLACED) and their stubs on window keep working; the real module
// imports them now.
// The shell's calls to its own functions. They are page globals (installProjectShell publishes
// them), and a script or a test may replace one (files-tab.ts hands renderOverview to
// drawWithFilesViewFromMain, sessions-tab.js and the Overview wrap what they must), so a call goes
// to the global as it is when the call is made, as the classic script's bare call did, and to this
// module's own function only when the page has none (a test that loads one module).
import { callable } from '../must';
import { unchecked } from '../stand-in';
function viaGlobal<F extends (...args: never[]) => unknown>(name: string, fallback: () => F): F {
  return unchecked<F>((...args: unknown[]): unknown => {
    const page: unknown = Reflect.get(window, name);
    return callable(typeof page === 'function' ? page : fallback())(...args);
  });
}
import * as folderGit from '../../src/renderer/views/project-page/folder-git';
import * as overview from '../../src/renderer/views/project-page/overview-page';
import * as projectWindow from '../../src/renderer/views/project-page/project-window';
import * as reveal from '../../src/renderer/views/project-page/reveal';
import * as routing from '../../src/renderer/views/project-page/routing';
import * as trackCard from '../../src/renderer/views/project-page/TrackCard';

export const own = {
  // routing.ts
  leaveWorking: viaGlobal<typeof routing.leaveWorking>('leaveWorking', () => routing.leaveWorking),
  showProjectOverview: viaGlobal<typeof routing.showProjectOverview>('showProjectOverview', () => routing.showProjectOverview),
  showRememberedProjectView: viaGlobal<typeof routing.showRememberedProjectView>('showRememberedProjectView', () => routing.showRememberedProjectView),
  showProjectTab: viaGlobal<typeof routing.showProjectTab>('showProjectTab', () => routing.showProjectTab),
  applySessionStatus: viaGlobal<typeof routing.applySessionStatus>('applySessionStatus', () => routing.applySessionStatus),
  ensureWorkingTerminalVisible: viaGlobal<typeof routing.ensureWorkingTerminalVisible>('ensureWorkingTerminalVisible', () => routing.ensureWorkingTerminalVisible),
  editingInPage: viaGlobal<typeof routing.editingInPage>('editingInPage', () => routing.editingInPage),
  enterWorking: viaGlobal<typeof routing.enterWorking>('enterWorking', () => routing.enterWorking),
  syncWorkingHeaderHeight: viaGlobal<typeof routing.syncWorkingHeaderHeight>('syncWorkingHeaderHeight', () => routing.syncWorkingHeaderHeight),
  refreshProjectViews: viaGlobal<typeof routing.refreshProjectViews>('refreshProjectViews', () => routing.refreshProjectViews),
  // overview-page.tsx
  renderOverview: viaGlobal<typeof overview.renderOverview>('renderOverview', () => overview.renderOverview),
  renderOverviewBody: viaGlobal<typeof overview.renderOverviewBody>('renderOverviewBody', () => overview.renderOverviewBody),
  renderPlanMeta: viaGlobal<typeof overview.renderPlanMeta>('renderPlanMeta', () => overview.renderPlanMeta),
  // folder-git.tsx
  applyGitStatus: viaGlobal<typeof folderGit.applyGitStatus>('applyGitStatus', () => folderGit.applyGitStatus),
  folderModeText: viaGlobal<typeof folderGit.folderModeText>('folderModeText', () => folderGit.folderModeText),
  folderSettingsText: viaGlobal<typeof folderGit.folderSettingsText>('folderSettingsText', () => folderGit.folderSettingsText),
  // project-window.ts
  switchProjectWindowTab: viaGlobal<typeof projectWindow.switchProjectWindowTab>('switchProjectWindowTab', () => projectWindow.switchProjectWindowTab),
  openProjectTabWindow: viaGlobal<typeof projectWindow.openProjectTabWindow>('openProjectTabWindow', () => projectWindow.openProjectTabWindow),
  renderGitCompareWindow: viaGlobal<typeof projectWindow.renderGitCompareWindow>('renderGitCompareWindow', () => projectWindow.renderGitCompareWindow),
  renderGitFileWindow: viaGlobal<typeof projectWindow.renderGitFileWindow>('renderGitFileWindow', () => projectWindow.renderGitFileWindow),
  // TrackCard.tsx
  cardSessionKey: viaGlobal<typeof trackCard.cardSessionKey>('cardSessionKey', () => trackCard.cardSessionKey),
  sessionsOfTrack: viaGlobal<typeof trackCard.sessionsOfTrack>('sessionsOfTrack', () => trackCard.sessionsOfTrack),
  buildCardSessionRow: viaGlobal<typeof trackCard.buildCardSessionRow>('buildCardSessionRow', () => trackCard.buildCardSessionRow),
  buildTrackCard: viaGlobal<typeof trackCard.buildTrackCard>('buildTrackCard', () => trackCard.buildTrackCard),
  // reveal.ts
  showTrackInDrawer: viaGlobal<typeof reveal.showTrackInDrawer>('showTrackInDrawer', () => reveal.showTrackInDrawer),
  trackGroupIndex: viaGlobal<typeof reveal.trackGroupIndex>('trackGroupIndex', () => reveal.trackGroupIndex),
} as const;
