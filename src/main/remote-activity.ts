// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The activity of a project for a paired phone: what the Activity tab shows, the
// search in the actions, what the project turned off, the review of the
// harness, and the update and restore of memory.md. The Activity tab's own handlers answer (activity/ipc.ts), after every
// field is checked here. A device downloads a history through remote-downloads.ts. Phones
// hear 'activity-changed' with the project's id, or null for every project.
import { SIGNAL_KINDS } from './activity/signal-kinds';
import { allow, allowEvent } from './remote-api';
import { fields, isBool, isInt, isString, isText, oneOf, optional } from './remote-checks';
import { isId } from './remote-factory-checks';

const TIME = isString(40);

allow('get-activity', [isId, optional(fields({ since: optional(TIME) }))]);
allow('search-activity', [
  isId,
  fields({
    text: isString(200),
    tool: isString(200),
    state: oneOf('open', 'ok', 'error', 'stopped'),
    sessionId: isString(200),
    agentType: isString(200),
    signal: fields({ kind: oneOf(...SIGNAL_KINDS), subject: isString(4000) }, ['kind', 'subject']),
    since: TIME,
    until: TIME,
    after: isInt(1, Number.MAX_SAFE_INTEGER),
    limit: isInt(1, 200),
  }),
]);
allow('get-activity-settings', [isId]);
allow('save-activity-setting', [isId, oneOf('index', 'cost', 'output', 'view', 'review', 'memory'), isBool]);
allow('review-activity', [isId]);
// A copy is named as the computer listed it, and `seen` is the hash of the file the user was asked about: memory-update.ts checks both.
allow('get-activity-memory', [isId]);
allow('start-memory-update', [isId]);
allow('restore-memory', [isId, isString(200), isText(64)]);
allowEvent('activity-changed');
