// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is done with an agent of the catalog: each needs a profile, so the agent becomes the user's first.
import type { AgentProfile } from '@axiboard/shared/agent-profile';
import type { Project } from '@axiboard/shared/remote/dto';
import type { Dialogs, Navigation } from '../../ui/contract';
import type { Link } from '../../link/link';
import { accepted, attempt } from '../../ui/attempt';
import { newSessionWith } from './list-actions';
import { scheduleAgent } from './page-actions';

interface Deps {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly navigation: Navigation;
}

/** Runs `next` with the profile of the ready agent: the one there is, or one made now with its skills. */
async function withCatalogAgent(deps: Deps, catalogId: string, next: (profile: AgentProfile) => unknown): Promise<void> {
  await attempt(deps.dialogs, async () => {
    await next(accepted(await deps.link.request('adopt-catalog-agent', catalogId)));
  });
}

export const newSessionFromCatalog = (deps: Deps, catalogId: string): Promise<void> => withCatalogAgent(deps, catalogId, ({ id }) => newSessionWith(deps, id));

export const askFromCatalog = (deps: Deps, catalogId: string): Promise<void> => withCatalogAgent(deps, catalogId, ({ id }) => deps.navigation.open('agents.ask', { focusOn: { agent: id } }));

export const customizeFromCatalog = (deps: Deps, catalogId: string): Promise<void> => withCatalogAgent(deps, catalogId, ({ id }) => deps.navigation.open('agents.page', { focusOn: { id, tab: 'instructions' } }));

export const scheduleFromCatalog = (deps: Deps, catalogId: string, projects: readonly Project[]): Promise<void> => withCatalogAgent(deps, catalogId, (profile) => scheduleAgent(deps, profile, projects));
