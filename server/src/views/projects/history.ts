// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Download the history…" from a project's settings, from "Delete old data" and before a project is removed: what period,
// what parts, and the file.
import { parsePeriod } from '@axiboard/shared/activity-rows';
import { accepted, attempt } from '../../ui/attempt';
import type { Shell } from '../../ui/hooks';
import { downloadHistory } from '../activity/history';
import { PERIOD_TEXT } from '../activity/model';

export async function downloadHistoryNow({ link, dialogs }: Pick<Shell, 'link' | 'dialogs'>, projectId: string): Promise<void> {
  await attempt(dialogs, async () => {
    const settings = accepted(await link.request('get-activity-settings', projectId));
    const choices = (['all', '30', '7'] as const).map((id) => ({ id, title: PERIOD_TEXT[id] }));
    const period = await dialogs.pick({ title: 'Download the history: which period?', choices });
    if (period !== null) await downloadHistory({ link, dialogs }, { projectId, settings, period: parsePeriod(period) });
  });
}
