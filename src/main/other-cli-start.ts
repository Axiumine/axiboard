// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The one start of a CLI the user added (other-clis.ts) that has no window: the terminal of Axiboard Server, which is this
// computer's own interface. open-terminal takes such a CLI from a window alone (app/open-terminal-options.ts), so it is
// told of this start by a mark that is compared by identity: no page, phone, schedule or session can give it.

import { randomUUID } from 'node:crypto';
import { fieldsOf } from '../common/unknown-values';

/** What open-terminal gets for its event when the interface of this computer asks: it has no sender. */
export const LOCAL_INTERFACE: { readonly sender?: undefined } = Object.freeze({});

interface OtherCliStartDeps {
  getHandler: (channel: string) => { fn: (...args: unknown[]) => unknown } | null | undefined;
  emit: (channel: string, ...args: unknown[]) => void;
}

type OtherCliStarted = { sessionId: string } | { error: string };

/** Opens one in a terminal of a folder, filed as a window files it. The command is the saved one, as for a window. */
export function otherCliStartOf({ getHandler, emit }: OtherCliStartDeps) {
  return async function startOtherCli(otherCliId: unknown, place: unknown): Promise<OtherCliStarted> {
    const { projectPath, projectId, trackId } = fieldsOf(place);
    if (typeof projectPath !== 'string' || !projectPath) return { error: 'A new session needs a folder' };
    const sessionId = randomUUID();
    // An id that is none is still asked for, so that it is refused and no shell starts in its place.
    const options = { type: 'terminal', projectId: projectId || null, trackId: trackId || null, otherCliId: typeof otherCliId === 'string' ? otherCliId : '' };
    const answer = fieldsOf(await getHandler('open-terminal')?.fn(LOCAL_INTERFACE, sessionId, projectPath, true, options));
    if (answer.ok !== true) return { error: typeof answer.error === 'string' ? answer.error : 'Could not start the session' };
    emit('projects-changed', 'sessions');
    return { sessionId };
  };
}
