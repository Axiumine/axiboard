// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which reviewers read a job's change, and with which model. Never haiku by
// default: the author of the pipeline found it too weak a reader.
import type { FactoryRisk, FactorySurface, ModelAlias, ReviewerRole } from './types';

/** The reviewers for a risk and the surfaces the change touches. */
function routeReviewers(
  risk: FactoryRisk,
  surfaces: readonly FactorySurface[],
): Partial<Record<ReviewerRole, ModelAlias>> {
  const reviewers: Partial<Record<ReviewerRole, ModelAlias>> = {
    code: risk === 'high' ? 'opus' : 'sonnet',
  };
  if (surfaces.includes('security')) reviewers.security = 'opus';
  if (surfaces.includes('ui')) {
    reviewers.ux = 'sonnet';
    reviewers.ui = 'sonnet';
  }
  return reviewers;
}

export { routeReviewers };
