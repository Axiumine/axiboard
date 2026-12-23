// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session's own menu offers beyond the basics, for a paired phone: setting it aside until later
// (app/session-later-wiring.ts) and its pull requests (app/session-pull-requests-wiring.ts). Each method is the
// window's own handler; this file only checks the shape of each parameter.

import { allow, allowEvent } from './remote-api';
import { fields, isString, optional, type Check } from './remote-checks';

const isId = isString(200);
const isSetAside = fields({ until: isString(40), note: optional(isString(1000)) }, ['until']);
/** Until when, or null to bring it back now; the handler refuses a date that is past. */
const isLater: Check = value => value === null || isSetAside(value);

allow('get-sessions-later');
allow('set-session-later', [isId, isLater]);
allowEvent('sessions-later-changed');

// Linking takes a GitHub address, which the handler checks; unlinking only forgets the link.
allow('get-session-pull-requests');
allow('link-pull-request', [isId, isString(2000)]);
allow('unlink-pull-request', [isId, isString(2000)]);
allowEvent('session-pull-requests-changed');
