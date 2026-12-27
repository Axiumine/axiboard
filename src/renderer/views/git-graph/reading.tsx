// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the tab shows while it reads the project's repositories, before anything else (a leaf module: paint.tsx re-exports it).

export function GitGraphReadingRepository() {
  return (
    <div className="gg-loading">
      <span className="gg-loading-dot"></span>Reading repository…
    </div>
  );
}
