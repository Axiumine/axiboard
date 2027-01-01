// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Activity view changes: the review of the sessions, the updates of memory.md, and what the project keeps.
import { INDEX_OFF_CONFIRM, REVIEW_CONFIRM, needsConfirm, settingRows } from '@axiboard/shared/activity-rows';
import { SAME_AS_COPIES, restoreMemoryText } from '@axiboard/shared/activity-text';
import type { ActivityUse } from '@axiboard/shared/activity-types';
import { accepted } from '../../ui/attempt';
import type { Shell } from '../../ui/hooks';
import { VIEW_IDS } from '../links';

type Asked = Pick<Shell, 'link' | 'dialogs' | 'navigation'>;

const openSession = ({ navigation }: Asked, projectId: string, sessionId: string): void => navigation.open(VIEW_IDS.session, { projectId, sessionId });

export async function reviewSessions(asked: Asked, projectId: string): Promise<void> {
  const { title, message: text, confirm: yes } = REVIEW_CONFIRM;
  if (!(await asked.dialogs.confirm({ title, text, yes, danger: true }))) return;
  const started = accepted(await asked.link.request('review-activity', projectId), 'The review did not start.');
  openSession(asked, projectId, started.sessionId);
}

export async function updateMemory(asked: Asked, projectId: string): Promise<void> {
  const started = accepted(await asked.link.request('start-memory-update', projectId), 'The update did not start.');
  openSession(asked, projectId, started.sessionId);
}

export async function restoreMemoryCopy({ link, dialogs }: Asked, projectId: string): Promise<void> {
  const state = accepted(await link.request('get-activity-memory', projectId));
  const { copy } = state;
  if (!copy) {
    dialogs.notice(SAME_AS_COPIES);
    return;
  }
  const text = restoreMemoryText(state.lines, copy.lines, new Date(copy.at).toLocaleString('en-US'));
  if (!(await dialogs.confirm({ title: 'Restore memory.md', text, yes: 'Restore', danger: true }))) return;
  const { saved } = accepted(await link.request('restore-memory', projectId, copy.name, state.hash), 'memory.md was not restored.');
  dialogs.notice(saved === null ? 'memory.md was restored.' : `memory.md was restored. What it held is in .axiboard-backup/${saved}.`);
}

/** The switches of the project's activity: each saves at once; turning the index off deletes what is kept, so it asks. */
export async function changeSetting({ link, dialogs }: Asked, projectId: string): Promise<void> {
  const settings = accepted(await link.request('get-activity-settings', projectId));
  const rows = settingRows(settings, link.has('start-memory-update'));
  const choices = rows.map(({ use, label, hint, on, disabled }) => ({ id: use, title: `${on && !disabled ? '[x]' : '[ ]'} ${label}`, detail: hint, disabled }));
  const picked = await dialogs.pick({ title: 'What the project keeps of its activity', choices });
  const row = rows.find(({ use }) => use === picked);
  if (row) await toggleSetting({ link, dialogs }, projectId, row);
}

/** Turns one switch the other way, at once; turning the index off asks first, as it deletes what is kept. */
export async function toggleSetting({ link, dialogs }: Pick<Asked, 'link' | 'dialogs'>, projectId: string, row: { readonly use: ActivityUse; readonly on: boolean }): Promise<void> {
  const on = !row.on;
  if (needsConfirm(row.use, on) && !(await dialogs.confirm({ title: INDEX_OFF_CONFIRM.title, text: INDEX_OFF_CONFIRM.message, yes: INDEX_OFF_CONFIRM.confirm, danger: true }))) return;
  accepted(await link.request('save-activity-setting', projectId, row.use, on));
}
