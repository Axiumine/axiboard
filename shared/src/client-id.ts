// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The id of an app outside Axiboard where a session's id goes (who started a
// session, who asks the user something): "client:<id>", which no session ever has.

const PREFIX = 'client:';

const clientIdOf = (id: string): string => `${PREFIX}${id}`;

// A template type: after `id is string`, a string that is no app's would read as `never`.
const isClientId = (id: unknown): id is `${typeof PREFIX}${string}` => typeof id === 'string' && id.startsWith(PREFIX);

/** The app's own id, from the one it has where a session's id goes. */
const idOfClient = (clientId: string): string => clientId.slice(PREFIX.length);

export { clientIdOf, idOfClient, isClientId };
