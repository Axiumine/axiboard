// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a tool of the voice did, in the log of changes: the kind of thing and to
// what, never the text of it. The user sees it there, and "undo the last thing"
// never passes over it to undo the one before (voice-changes.ts).

import type { ChangeLog } from '../../manage/change-log';
import { VOICE_ID } from '../voice-id';

type Done =
  | { op: 'add_note'; project: string }
  | { op: 'put_draft' | 'send_to_session' | 'watch' | 'stop_session'; session: string };
export type NoteDone = (done: Done) => void;
/** The project a session is in. */
export type ProjectOf = (sessionId: string) => { id: string; name: string } | null;

/** `confirmed`: the user wanted it, and there is no way back. */
export const recorder = (changes: () => Pick<ChangeLog, 'record'>, projectOf: ProjectOf): NoteDone => (done) => {
  const target = 'session' in done
    ? { targetType: 'session' as const, targetId: done.session, targetProjectId: projectOf(done.session)?.id ?? null }
    : { targetType: 'project' as const, targetId: done.project, targetProjectId: done.project };
  changes().record({ sessionId: VOICE_ID, projectId: null, tool: done.op, op: done.op, ...target, before: {}, after: {}, confirmed: true });
};
