// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the History's commands are drawn: at the end of the Git tab's row of views
// (git-workspace/GitWorkspaceParts.tsx), or in the History itself where there is no such row.

/** The end of the row of views of the Git tab, where the History in `body` puts its commands; null without one. */
export function gitGraphCommandsHost(body: HTMLElement): HTMLElement | null {
  return body.parentElement?.querySelector<HTMLElement>(':scope > .git-workspace-subnav > .git-workspace-commands') ?? null;
}
