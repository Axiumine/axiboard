// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Overview tab's body (legacy renderOverviewBody's template): the Tracks section with its cards
// (TrackCard.tsx), and the side column the side cards fill (renderSideCards).
import type { ReactElement, ReactNode } from 'react';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';

export function OverviewBody({ hint, cards, onNewTrack }: { hint: boolean; cards: ReactNode; onNewTrack: () => void }): ReactElement {
  return (
    <div className="ws-grid">
      <div className="ws-main">
        <div className="ws-section-head">
          <span className="ws-section-title">Tracks</span>
          <span className="ws-flex"></span>
          <button type="button" className="ws-ghost" id="ws-new-track" onClick={onNewTrack}>
            <Icon svg={PICONS.plus(12)} />
            <span>New track</span>
          </button>
        </div>
        <div className="ws-cards" id="ws-cards">
          {cards}
          {/* The hint, when there is one, stays last. */}
          {hint ? <div className="ws-hint">Start a session from the header, or add tracks for the lines of work in this project.</div> : null}
        </div>
      </div>
      <div className="ws-side" id="ws-side"></div>
    </div>
  );
}
