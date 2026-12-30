// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Start/End Code Review button of the details' files bar (D2b: the
// component of settings.ts's gitGraphCodeReviewControlsHtml). Nothing when the
// open record has no review key (uncommitted changes, nothing open). Its click
// is the component's own handler (gitGraphWireCodeReviewControls, which a
// golden calls on hand-made markup, stays in settings.ts).
import { gitGraphCodeReviewKeyFor, gitGraphEndCodeReview, gitGraphStartCodeReview } from './settings';
import type { SettingsState } from './settings';
import { useGgDraw } from '../root';

export function GitGraphCodeReviewControls({ state }: Readonly<{ state: SettingsState }>) {
  const ctx = useGgDraw();
  const key = gitGraphCodeReviewKeyFor(state.detailsData);
  if (!key) return null;
  const label = state.codeReview && state.codeReview.key === key ? 'End Code Review' : 'Start Code Review';
  const toggle = () => {
    if (!ctx) return;
    const current: SettingsState = ctx.state;
    if (current.codeReview) void gitGraphEndCodeReview(ctx.project, current, ctx.body);
    else void gitGraphStartCodeReview(ctx.project, current, ctx.body);
  };
  return (
    <button type="button" className="gg-toggle-btn gg-code-review-btn" id="gg-code-review-toggle" onClick={toggle}>
      {label}
    </button>
  );
}
