// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { BANNER_LABELS, FINAL_STAGES, bannerText, canFeedback, jobOfPr } from '@axiboard/shared/factory-board-model';
import type { ComposerMode } from '@axiboard/shared/factory-job-actions';
import type { FactoryJobDto, FactoryStateDto } from '@axiboard/shared/remote/dto-factory';

// The banner over an open pull request the factory made: who made it, a way into its job, and the two things a person does to a pull
// request that is ready (send feedback for another build, or reject it). Nothing for any other pull request, or while the factory is
// off. The words and the rules are the desktop's banner's. Pure: components/factory/FactoryJobBanner.tsx draws it.

export type BannerButton = { key: 'open' | 'feedback' | 'reject'; label: string; mode: ComposerMode | null };

export type Banner = { job: FactoryJobDto; text: string; buttons: BannerButton[] };

/** The banner of a pull request (its number, and its repository's folder or its address), or null when the factory did not make it. */
export function bannerOf(state: FactoryStateDto | undefined, repoPath: string, pr: { number: number; url?: string }): Banner | null {
  const job = state?.enabled ? jobOfPr(state.jobs, { repoPath, pr }) : undefined;
  if (!job) return null;
  const buttons: BannerButton[] = [{ key: 'open', label: BANNER_LABELS.open, mode: null }];
  if (canFeedback(job)) buttons.push({ key: 'feedback', label: BANNER_LABELS.feedback, mode: 'feedback' });
  if (!FINAL_STAGES.includes(job.stage)) buttons.push({ key: 'reject', label: BANNER_LABELS.reject, mode: 'reject' });
  return { job, text: bannerText(job.title), buttons };
}
