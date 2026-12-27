// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How an app outside Axiboard is named in the rest of it: by its id where a
// session's id goes (shared/src/client-id.ts), and by its name where the user reads it.

import { clientIdOf, idOfClient, isClientId } from '../../../shared/src/client-id';
import { originOf, starterIdOf, type SessionOrigin } from '../../../shared/src/session-origin';
import { fieldsOf } from '../../common/unknown-values';

export { clientIdOf, isClientId };

const REMOVED = 'An app outside Axiboard';

type NameOf = (id: string) => string | null;

// The names are in the database (client-store.ts), which is opened later.
const names: { of: NameOf } = { of: () => null };

/** Where the names are read from now on. */
export function readClientNames(nameOf: NameOf): void {
  names.of = nameOf;
}

/** The name of an app by the id it has here, also of one that was removed; null for the id of anything else. */
export function clientName(id: unknown): string | null {
  return isClientId(id) ? (names.of(idOfClient(id)) ?? REMOVED) : null;
}

/** What a session's row says of its start: the session or the app that asked for it, with the app's name, or where the user did, when not in the window. */
export function startedFrom(launchedBy: string | null | undefined): { launchedBy: string | null; launchedFrom?: string; origin?: SessionOrigin } {
  const name = clientName(launchedBy);
  const origin = originOf(launchedBy);
  return { launchedBy: starterIdOf(launchedBy), ...(name !== null && { launchedFrom: name }), ...(origin && { origin }) };
}

/**
 * Whether an app outside Axiboard asked for a session: by the launch it starts
 * with (remote-launch.ts), or, when it goes on later, by what was kept of it.
 */
export const isClientSession = (launch: unknown, kept: { launchedBy?: string | null } | null | undefined): boolean => isClientId(fieldsOf(launch).launchedBy) || isClientId(kept?.launchedBy);
