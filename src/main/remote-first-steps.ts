// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The first steps in Axiboard (onboarding.ts) for a paired device, and whether the GitHub account of the computer has
// starred Axiboard (github-star.ts). Closed on a device, the steps are closed for the computer too: they are of the install.
import type { FirstSteps } from '../common/ipc/onboarding-api';
import { allow } from './remote-api';

export function offerFirstSteps({ steps, end }: { steps: () => FirstSteps | null; end: () => void }): void {
  allow('get-first-steps', [], { local: true, run: steps });
  allow('end-first-steps', [], {
    local: true,
    run: (): { ok: true } => {
      end();
      return { ok: true };
    },
  });
}

// It only reads: the token of the login is neither kept nor sent, and the star is the user's to give, on GitHub.
allow('get-github-star');
