// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni

/** What is shown at the start: every step to a new install, the voice alone to one from before it. */
export type FirstSteps = 'all' | 'voice';

/** The first steps in Axiboard (src/main/onboarding.ts). */
export interface OnboardingApi {
  /** What to show now; null once they were seen. */
  getFirstSteps(): Promise<FirstSteps | null>;
  /** They were closed, and are not shown again by themselves. */
  endFirstSteps(): Promise<void>;
}
