// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/plans/install.ts (plans-memory-view.js's names), for the tests that drive a page by them
// (testing/page-names/README.md): the functions the other scripts call by name, and currentPlanFilename,
// currentPlanFilePath and currentPlanContent, which that script declared with `let` (window accessors).
import { withReveal } from '../../../../src/renderer/views/sidebar/reveal';
import { currentPlan, hideAllViewers, hidePlanViewer, hideViewerPanels, loadPlans, markActivePlan, openPlan, setPlansSearchMatch } from '../../../../src/renderer/views/plans/controller';
import { pageWindow } from '../../publish';

export function installPlans(target: Record<string, unknown> = pageWindow()): void {
  target.loadPlans = loadPlans;
  target.setPlansSearchMatch = setPlansSearchMatch;
  target.markActivePlan = markActivePlan;
  target.openPlan = withReveal('openPlan', openPlan);
  target.hideViewerPanels = hideViewerPanels;
  target.hideAllViewers = hideAllViewers;
  target.hidePlanViewer = hidePlanViewer;
  for (const [name, key] of [
    ['currentPlanFilename', 'filename'],
    ['currentPlanFilePath', 'filePath'],
    ['currentPlanContent', 'content'],
  ] as const) {
    Object.defineProperty(target, name, {
      get: () => currentPlan[key],
      set: (value: string) => {
        currentPlan[key] = value;
      },
      configurable: true,
      enumerable: true,
    });
  }
}
