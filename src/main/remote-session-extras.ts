// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session's own menu offers beyond the basics, for a paired phone: setting it aside until later
// (app/session-later-wiring.ts) and its pull requests (app/session-pull-requests-wiring.ts), and the questions that
// wait for an answer (open-questions.ts). Each method is the window's own handler; this file only checks the shape of
// each parameter, and leaves the agent's words out of a question where the user keeps them off the phones.

import { fieldsOf, isList } from '../common/unknown-values';
import { ATTENTION_BODY } from './alert-words';
import { getHandler } from './ipc-registry';
import { agentWordsStayHere } from './remote-agent-words';
import { allow, allowEvent } from './remote-api';
import { stateForPhones } from './remote-background';
import { arrayOf, type Check, fields, isBool, isInt, isString, isText, optional } from './remote-checks';

const isId = isString(200);
/** The reason is optional, and a form that has none sends it empty. */
const isSetAside = fields({ until: isString(40), note: optional(isText(1000)) }, ['until']);
/** Until when, or null to bring it back now; the handler refuses a date that is past. */
const isLater: Check = (value) => value === null || isSetAside(value);

allow('get-sessions-later');
allow('set-session-later', [isId, isLater]);
allowEvent('sessions-later-changed');

// The map of the sessions (ipc/session-map.ts): who asked which agent, and what each session made.
const areIds = arrayOf(isId, 5000);
allow('get-session-map', [areIds, areIds]);

// Linking takes a GitHub address, which the handler checks; unlinking only forgets the link.
allow('get-session-pull-requests');
allow('link-pull-request', [isId, isString(2000)]);
allow('unlink-pull-request', [isId, isString(2000)]);
allowEvent('session-pull-requests-changed');

/** The window's list; with "Agent's Words in the Phones' Alerts" off, each says only that it waits. */
async function getOpenQuestions(): Promise<unknown> {
  const questions = await getHandler('get-open-questions')?.fn(null);
  const isHidden = await agentWordsStayHere();
  if (!isList(questions)) return [];
  return isHidden ? questions.map((question) => ({ ...fieldsOf(question), text: ATTENTION_BODY })) : questions;
}

allow('get-open-questions', [], { run: getOpenQuestions });
allow('dismiss-open-question', [isId]);

/** What a session asks a permission for (asked-permissions.ts), told as its question would be. */
async function getAskedPermission(_client: unknown, sessionId: string): Promise<unknown> {
  return (await agentWordsStayHere()) ? null : ((await getHandler('get-asked-permission')?.fn(null, sessionId)) ?? null);
}

allow('get-asked-permission', [isId], { run: getAskedPermission });
// The handler reads the request again, and types nothing when it is not the one the device shows.
allow('answer-permission', [isId, isId, isBool]);

// What a session changed with its tools, and its undo (ipc/session-changes.ts): the handler refuses what cannot be undone.
allow('get-changed-sessions');
allow('get-session-changes', [isId]);
allow('undo-session-change', [isId, isInt(0, Number.MAX_SAFE_INTEGER)]);
allowEvent('session-changes-changed');

// The quiet mark of the lists and what a session awaits, as they come and go (get-session-states says them too).
allowEvent('session-quiet');
allowEvent('session-awaiting');

/** The window's list, in place of the plain one of remote-api.ts: the names of what runs in the background stay on the computer. */
async function getSessionStates(): Promise<unknown> {
  const states = await getHandler('get-session-states')?.fn(null);
  return isList(states) ? states.map(stateForPhones) : [];
}

allow('get-session-states', [], { run: getSessionStates });
