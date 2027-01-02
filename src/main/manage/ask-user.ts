// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A tool's question to the user (confirmations.ts). The call goes on only on a
// yes, and only while the session that asked may still use the tools.

import type { ConfirmationDetail } from '../../common/ipc/confirmations-api';
import type { Wish } from '../screen/signed-for';
import type { Caller } from '../session-control-read';
import { askerName } from '../session-title';
import { NOT_OPEN, TURNED_OFF } from '../session-control-messages';
import type { ControlLiveState } from '../session-control-types';
import { quoted } from './confirm-text';
import type { Outcome } from './confirmations';
import type { ManageSources } from './manage-types';

export interface AskUserDeps {
  app: Pick<ManageSources, 'confirmations' | 'cliTitleOf'>;
  db: { getMeta(id: string): { name?: string | null } | null | undefined; getCachedSessionInfo(id: string): { aiTitle?: string | null; summary?: string | null } | null | undefined };
  runningSession: (id: string) => ControlLiveState | null;
  settingsFor: (folder: string) => { agentSessions?: boolean };
  refuse: (message: string) => never;
  /** What became of a question, before the call goes on or ends. */
  answered?: (sessionId: string, outcome: Outcome) => void;
}

export interface Ask {
  tool: string;
  title: string;
  details: ConfirmationDetail[];
  /** 'computer': no paired phone hears of it, or answers it. */
  where?: 'computer';
  /** What a phone may sign for to say yes (screen/signed-yes.ts). */
  wish?: Wish;
}

export type AskUser = (caller: Caller, ask: Ask, signal?: AbortSignal) => Promise<void>;

const ONE_OPEN = 'A question of yours already waits for the user: call again once it is answered.';
const NOT_DONE: Record<Exclude<Outcome, 'yes'>, string> = {
  no: 'The user said no, so nothing was done.',
  timeout: 'The user did not answer in time, so nothing was done.',
  cancelled: 'The call was cancelled, so nothing was done.',
  closed: 'The question was closed without an answer, so nothing was done.',
};

export function createAskUser({ app, db, runningSession, settingsFor, refuse, answered }: AskUserDeps): AskUser {
  const nameOf = (id: string): string => askerName({ meta: db.getMeta(id), row: db.getCachedSessionInfo(id), live: { _cliTitle: app.cliTitleOf?.(id) ?? null } });
  return async (caller, ask, signal) => {
    const question = { sessionId: caller.id, from: quoted(nameOf(caller.id)), ...ask };
    const asked = app.confirmations().request(question, signal ? { signal } : {}) ?? refuse(ONE_OPEN);
    const outcome = await asked.answer;
    answered?.(caller.id, outcome);
    if (outcome !== 'yes') refuse(NOT_DONE[outcome]);
    const session = runningSession(caller.id) ?? refuse(NOT_OPEN);
    if (!settingsFor(session.projectPath).agentSessions) refuse(TURNED_OFF);
  };
}
