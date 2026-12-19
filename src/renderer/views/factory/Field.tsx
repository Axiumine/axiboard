// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ReactElement, ReactNode } from 'react';

/** A labelled setting, in the markup of the settings pages. */
export function Field({ label, hint, children }: Readonly<{ label: string; hint?: string; children: ReactNode }>): ReactElement {
  return (
    <div className="settings-field fx-field">
      <div className="settings-field-info">
        <span className="settings-label">{label}</span>
        {hint === undefined ? null : <div className="settings-description">{hint}</div>}
      </div>
      <div className="settings-field-control">{children}</div>
    </div>
  );
}
