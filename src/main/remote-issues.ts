// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The GH Issues view for a paired phone: which of its channels a phone may call (remote-api.ts). projects.ts checks
// that the folder is attached to the project (requireGitFolder), and issues.ts, issue-detail.ts and issue-edits.ts
// check every value again, so this file only checks the shape of each parameter. Parameters are positional, in the
// order of the IPC handlers in ipc/github.ts.
//
// Every change goes through one channel, edit-issue, whose parameters are checked here against issue-edits.ts's own
// table of kinds: what a phone may send is exactly what the desktop takes. The phone asks before closing one.
//
// The new issue page reads the repository's templates (and its id), and the pickers its labels, people and
// milestones.

import { MAX_QUERY_LENGTH } from '../../shared/src/issue-query';
import { checkParams } from './issue-edits';
import { allow } from './remote-api';
import { fields, isMaxAge, isPath, isPlainObject, isString, isText, oneOf, optional, type Check } from './remote-checks';

const isId = isString(200);
// A remote's name, never something that reads as an option.
const isRemote: Check = (v) => typeof v === 'string' && isString(200)(v) && !v.startsWith('-');
const isNumber: Check = (v) => typeof v === 'number' && Number.isInteger(v) && v > 0 && v < 1e9;
const isCursor = isString(500);

const LIST_OPTS = optional(fields({ remote: optional(isRemote), query: optional(isText(MAX_QUERY_LENGTH)), after: optional(isCursor), maxAge: optional(isMaxAge) }));
const ISSUE_OPTS = fields({ remote: optional(isRemote), number: isNumber, after: optional(isCursor) }, ['number']);
const CANDIDATE_OPTS = fields({ remote: optional(isRemote), kind: oneOf('labels', 'users', 'milestones'), query: optional(isText(200)) }, ['kind']);
const TEMPLATE_OPTS = optional(fields({ remote: optional(isRemote) }));
const EDIT_PARAMS: Check = (v) => isPlainObject(v) && (v.remote === undefined || v.remote === null || isRemote(v.remote)) && !('error' in checkParams(v));

allow('get-issues', [isId, isPath, LIST_OPTS]);
allow('get-issue', [isId, isPath, ISSUE_OPTS]);
allow('get-issue-candidates', [isId, isPath, CANDIDATE_OPTS]);
allow('get-issue-templates', [isId, isPath, TEMPLATE_OPTS]);
allow('edit-issue', [isId, isPath, EDIT_PARAMS]);
