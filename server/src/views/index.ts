// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Every view, in the order of the tabs. An area adds its views in its own folder: this file changes only for a new area.
import { VIEWS as terminal } from './terminal/index';
import { VIEWS as sessions } from './sessions/index';
import { VIEWS as sessionOverview } from './session-overview/index';
import { VIEWS as agents } from './agents/index';
import { VIEWS as away } from './away/index';
import { VIEWS as plan } from './plan/index';
import { VIEWS as alerts } from './alerts/index';
import { VIEWS as access } from './access/index';
import { VIEWS as git } from './git/index';
import { VIEWS as worktrees } from './worktrees/index';
import { VIEWS as github } from './github/index';
import { VIEWS as gitlab } from './gitlab/index';
import { VIEWS as mergeQueue } from './merge-queue/index';
import { VIEWS as files } from './files/index';
import { VIEWS as search } from './search/index';
import { VIEWS as tasks } from './tasks/index';
import { VIEWS as schedules } from './schedules/index';
import { VIEWS as factory } from './factory/index';
import { VIEWS as overview } from './overview/index';
import { VIEWS as activity } from './activity/index';
import { VIEWS as settings } from './settings/index';
import { VIEWS as updates } from './updates/index';
import { VIEWS as usage } from './usage/index';
import { VIEWS as processes } from './processes/index';
import { VIEWS as installers } from './installers/index';
import { VIEWS as agentSetup } from './agent-setup/index';
import { VIEWS as knowledge } from './knowledge/index';
import { VIEWS as landing } from './landing/index';
import { VIEWS as promptImprover } from './prompt-improver/index';
import { VIEWS as database } from './database/index';
import { VIEWS as projects } from './projects/index';
import { VIEWS as shortcuts } from './shortcuts/index';
import { VIEWS as firstSteps } from './first-steps/index';
import { VIEWS as support } from './support/index';
import { VIEWS as voice } from './voice/index';
import type { ViewDefinition } from '../ui/contract';

export const ALL_VIEWS: readonly ViewDefinition[] = [
  ...terminal,
  ...sessions,
  ...sessionOverview,
  ...agents,
  ...away,
  ...plan,
  ...alerts,
  ...access,
  ...git,
  ...worktrees,
  ...github,
  ...gitlab,
  ...mergeQueue,
  ...landing,
  ...files,
  ...search,
  ...tasks,
  ...schedules,
  ...factory,
  ...overview,
  ...activity,
  ...settings,
  ...updates,
  ...usage,
  ...processes,
  ...installers,
  ...agentSetup,
  ...knowledge,
  ...promptImprover,
  ...database,
  ...projects,
  ...shortcuts,
  ...firstSteps,
  ...support,
  ...voice,
];
