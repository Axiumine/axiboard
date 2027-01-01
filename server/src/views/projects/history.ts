// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Download the history…" from a project's settings, from "Delete old data" and before a project is removed: the
// download of Activity, with the settings read first, which say what parts there are.
import { accepted, attempt } from '../../ui/attempt';
import type { Shell } from '../../ui/hooks';
import { downloadHistory } from '../activity/history';

export async function downloadHistoryNow({ link, dialogs }: Pick<Shell, 'link' | 'dialogs'>, projectId: string): Promise<void> {
  await attempt(dialogs, async () => {
    const settings = accepted(await link.request('get-activity-settings', projectId));
    await downloadHistory({ link, dialogs }, { projectId, settings });
  });
}
