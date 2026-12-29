// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Compacting the database, and deleting a project's old data after a yes.
import { compactedText, notCompactedText, oldDataQuestion } from '@axiboard/shared/maintenance-text';
import type { OldDataDeleted } from '@axiboard/shared/maintenance-types';
import { errorText, type ActionDeps } from '../processes/deps';
import { compact, deleteParts, type OldDataAsked } from './data';

/** Answers what to say of it; null when it failed, which is said. */
export async function compactNow({ link, dialogs }: ActionDeps): Promise<string | null> {
  try {
    return compactedText(await compact(link));
  } catch (error) {
    dialogs.notice(notCompactedText(errorText(error)), 'error');
    return null;
  }
}

/** `counts` are the words of what each chosen part has. Answers null when the user says no, or when it failed. */
export async function deleteOld({ link, dialogs }: ActionDeps, asked: OldDataAsked & { readonly counts: readonly string[] }): Promise<OldDataDeleted | null> {
  if (!(await dialogs.confirm({ ...oldDataQuestion(asked.day, asked.counts), danger: true }))) return null;
  try {
    return await deleteParts(link, asked);
  } catch (error) {
    dialogs.notice(errorText(error), 'error');
    return null;
  }
}
