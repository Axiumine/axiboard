// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What was noticed in the text of a skill (invisible characters, encoded blocks, a download run at once), above it.
import type { ReactElement } from 'react';

export function Warnings({ warnings }: Readonly<{ warnings: readonly string[] | undefined }>): ReactElement | null {
  if (!warnings?.length) return null;
  return (
    <div className="agp-warnings" role="note">
      {warnings.map((warning) => (
        <span key={warning} className="agp-tag-warn">
          {warning}
        </span>
      ))}
    </div>
  );
}
