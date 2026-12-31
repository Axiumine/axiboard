// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Reviews, landing rules, the roles of a project, two-agent tries, resume notes and trials for a paired device: the
// window's handlers (agents/quality/ipc.ts, agents/trials/ipc.ts). The engine keeps the folders to those of the project.
// None of these types anything into a session that is there.

import { allow } from './remote-api';
import { isBool, isDuel, isId, isIdOrNull, isInstructions, isLanding, isLandingAsked, isLandingRules, isPath, isReview, isRole, isSlot, isTrialCase, isTrialDraft } from './remote-agents-checks';

allow('preview-agent-review', [isReview]);
allow('ask-agent-review', [isReview]);
allow('get-agent-reviews', [isId]);
allow('get-agent-landing-settings', [isId]);
allow('set-agent-landing-rules', [isId, isLandingRules]);
allow('set-agent-project-role', [isId, isRole, isIdOrNull]);
allow('check-agent-landing', [isLandingAsked]);
allow('allow-agent-landing', [isLanding]);
allow('get-agent-duel-repositories', [isId]);
allow('start-agent-duel', [isDuel]);
allow('get-agent-duel', [isId]);
allow('keep-agent-duel', [isId, isSlot]);
allow('get-agent-resume-note', [isId]);
allow('dismiss-agent-resume-note', [isId]);

allow('get-agent-trials', [isId]);
allow('get-agent-trial-folders', [isId]);
allow('save-agent-trial', [isId, isTrialCase]);
allow('remove-agent-trial', [isId]);
allow('draft-agent-trial', [isTrialDraft]);
allow('plan-agent-trials', [isId]);
allow('start-agent-trials', [isId]);
allow('stop-agent-trials');
allow('decide-agent-trials', [isId, isBool]);
allow('propose-agent-instructions', [isId, isInstructions]);
allow('decide-agent-proposal', [isId, isBool]);
allow('plan-agent-calibration', [isId, isId, isPath]);
allow('start-agent-calibration', [isId, isId, isPath]);
allow('get-agent-results', [isId]);
