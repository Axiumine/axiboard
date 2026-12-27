// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The functions of the Session Overview's parts, for the table the calls between them go through (overview.ts).
import { ensureOverviewPrefs, overviewPrefsKey, overviewProjectScope, setOverviewScope, mergeOverviewPrefs, setOverviewPrefs, turnOverviewPage } from './overview-scope';
import { overviewFolderLabel, overviewFolderOf, overviewProjectOf, overviewSessions, overviewAppliedPrefs, overviewFilterChips, drawOverviewHeader } from './overview-data';
import { drawOverviewCards, placeOverviewNode, overviewCurrentCard, paintOverviewGroupHeader, toggleOverviewGroup } from './overview-draw';
import { ensureOverviewCard, fillOverviewCardHeader, releaseOverviewCard, buildOverviewCard, overviewCardMenuItems } from './overview-card';
import { overviewHolderOf, selectOverviewCard, overviewFocus, toggleOverviewMaximize, overviewMaximizedId } from './overview-focus';
import { layoutSessionOverview } from './overview-layout';
import { onOverviewKeydown, navigateOverview, cycleOverview } from './overview-keys';
import { isSessionOverviewOpen, openSessionOverview, closeSessionOverview, overviewOwnsSessionsTab, reopenCoveredOverview, toggleSessionOverview, openSessionNormally, overviewAdopt, refreshSessionOverview, overviewLastResults, noteNewTerminals, scheduleOverviewRefresh, onAppRestored } from './overview-open';
import { ensureOverviewGroup, overviewContext, renderSessionOverview } from './overview-render';

export const partFunctions = {
  ensureOverviewPrefs,
  overviewPrefsKey,
  overviewProjectScope,
  setOverviewScope,
  isSessionOverviewOpen,
  openSessionOverview,
  closeSessionOverview,
  overviewOwnsSessionsTab,
  reopenCoveredOverview,
  toggleSessionOverview,
  openSessionNormally,
  overviewAdopt,
  refreshSessionOverview,
  overviewLastResults,
  setOverviewPrefs,
  mergeOverviewPrefs,
  noteNewTerminals,
  scheduleOverviewRefresh,
  overviewFolderLabel,
  overviewFolderOf,
  overviewProjectOf,
  overviewSessions,
  overviewContext,
  renderSessionOverview,
  drawOverviewHeader,
  overviewAppliedPrefs,
  overviewFilterChips,
  drawOverviewCards,
  placeOverviewNode,
  overviewCurrentCard,
  ensureOverviewGroup,
  toggleOverviewGroup,
  paintOverviewGroupHeader,
  ensureOverviewCard,
  fillOverviewCardHeader,
  releaseOverviewCard,
  buildOverviewCard,
  overviewCardMenuItems,
  overviewHolderOf,
  selectOverviewCard,
  overviewFocus,
  toggleOverviewMaximize,
  overviewMaximizedId,
  turnOverviewPage,
  layoutSessionOverview,
  onOverviewKeydown,
  navigateOverview,
  cycleOverview,
  onAppRestored,
};
