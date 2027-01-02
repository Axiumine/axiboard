// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Pull Requests tab for a paired phone: which of its channels a phone may
// call (remote-api.js). projects.js checks that the folder is attached to the
// project (requireAttachedFolder) and pull-requests.js allows only its own
// actions and merge methods, so this file only checks the shape of each
// parameter. Parameters are positional, in the order of the IPC handlers in
// main.js.
//
// A phone may merge and close pull requests: a paired phone can already run
// any command in a terminal session, so holding these back would protect
// nothing. The phone asks before each of them, as the desktop does.
//
// There are no events here: the phone reloads the list after an action.
//
// An open pull request's tabs read through pull-request-detail.js, and every
// other change goes through one channel, edit-pull-request, whose parameters
// are checked here against pull-request-edits.js's own table of kinds: what a
// phone may send is exactly what the desktop takes.

import { allow } from './remote-api';
import { fields, isBool, isMaxAge, isPath, isPlainObject, isString, oneOf, optional, type Check } from './remote-checks';
import { checkParams } from './pull-request-edits';
import { MAX_FILE_BYTES, MAX_FILES } from './pull-request-conflicts';
import { MAX_NUMBERS } from './pull-request-search';
import { fieldsOf, isList } from '../common/unknown-values';

const isId = isString(200);
const arrayOf =
  (check: Check, max: number): Check =>
  (v) =>
    isList(v) && v.length > 0 && v.length <= max && v.every(check);

// A remote's name, never something that reads as an option.
const isRemote: Check = (v) => typeof v === 'string' && isString(200)(v) && !v.startsWith('-');
const isNumber: Check = (v) => typeof v === 'number' && Number.isInteger(v) && v > 0 && v < 1e9;
const isPageSize: Check = (v) => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 100;
const isHash: Check = (v) => typeof v === 'string' && /^[0-9a-f]{40}$/.test(v);
const isJobId: Check = (v) => typeof v === 'number' && Number.isSafeInteger(v) && v > 0; // GitHub Actions job ids pass 10^9
const isQuery: Check = (v) => typeof v === 'string' && v.length <= 200;
const isText: Check = (v) => typeof v === 'string' && v.length <= 65536;

const LIST_OPTS = optional(fields({ remote: optional(isRemote), maxAge: optional(isMaxAge) }));
const PAGE_OPTS = fields(
  {
    remote: optional(isRemote),
    states: arrayOf(oneOf('CLOSED', 'MERGED'), 2),
    first: optional(isPageSize),
    after: optional(isString(500)),
  },
  ['states'],
);
const FILES_OPTS = fields({ remote: optional(isRemote), number: isNumber }, ['number']);
// The same as ACTIONS and MERGE_METHODS in pull-requests.js.
const ACTION_PARAMS = fields(
  {
    remote: optional(isRemote),
    number: isNumber,
    action: oneOf('merge', 'draft', 'ready', 'close', 'reopen'),
    method: optional(oneOf('merge', 'squash', 'rebase')),
    deleteBranch: optional(isBool),
    headOid: optional(isHash),
  },
  ['number', 'action'],
);

const NUMBER_OPTS = fields({ remote: optional(isRemote), number: isNumber }, ['number']);
const CONVERSATION_OPTS = fields({ remote: optional(isRemote), number: isNumber, after: optional(isString(500)) }, ['number']);
const COMMIT_OPTS = fields({ remote: optional(isRemote), sha: isHash }, ['sha']);
const LOG_OPTS = fields({ remote: optional(isRemote), jobId: isJobId }, ['jobId']);
const BRANCH_OPTS = optional(fields({ remote: optional(isRemote), query: optional(isQuery) }));
const CANDIDATE_OPTS = fields({ remote: optional(isRemote), kind: oneOf('labels', 'users'), query: optional(isQuery) }, ['kind']);
const MARKDOWN_OPTS = fields({ remote: optional(isRemote), text: isText }, ['text']);
// A file of a pull request or of one of its commits; pull-request-file-diff.js checks what its paths say.
const isFilePath: Check = (v) => typeof v === 'string' && v.length <= 4096;
const FILE_DIFF_OPTS = fields(
  {
    remote: optional(isRemote),
    number: optional(isNumber),
    sha: optional(isHash),
    path: isFilePath,
    oldPath: optional(isFilePath),
    status: optional(oneOf('added', 'deleted', 'modified', 'renamed')),
  },
  ['path'],
);
// The conflicts with the target branch, which pull-request-conflicts.ts reads and never changes; it checks the branch's name.
const isBase: Check = (v) => typeof v === 'string' && !!v && isString(250)(v) && !v.startsWith('-');
const CONFLICT_OPTS = fields({ forge: oneOf('github', 'gitlab'), remote: optional(isRemote), number: isNumber, base: isBase }, ['forge', 'number', 'base']);
const OVERLAP_OPTS = fields({ forge: oneOf('github', 'gitlab'), remote: optional(isRemote), number: isNumber }, ['forge', 'number']);
// What the search looks through: as many as pull-request-search.ts reads at once.
const TEXTS_OPTS = fields({ remote: optional(isRemote), numbers: arrayOf(isNumber, MAX_NUMBERS) }, ['numbers']);
// Their resolution: the commits whose conflicts were read, and a choice for each file. pull-conflict-resolve.ts merges the
// same commits, checks the choices against the conflicts and pushes to the request's branch, never with force.
const MAX_BLOCKS = 10_000;
const isCommit: Check = (v) => typeof v === 'string' && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(v);
const isTyped: Check = (v) => typeof v === 'string' && v.length <= MAX_FILE_BYTES;
const isSide = oneOf('ours', 'theirs');
const isBlockChoice: Check = (v) => oneOf('ours', 'theirs', 'both')(v) || fields({ text: isTyped }, ['text'])(v);
const isConflictPath: Check = (v) => isFilePath(v) && v !== '';
const isFileChoice: Check = (v) => fields({ path: isConflictPath, side: isSide }, ['path', 'side'])(v) || fields({ path: isConflictPath, blocks: arrayOf(isBlockChoice, MAX_BLOCKS) }, ['path', 'blocks'])(v);
const RESOLVE_OPTS = fields({ forge: oneOf('github', 'gitlab'), remote: optional(isRemote), number: isNumber, base: isBase, commits: fields({ base: isCommit, head: isCommit }, ['base', 'head']), files: arrayOf(isFileChoice, MAX_FILES) }, ['forge', 'number', 'base', 'commits', 'files']);
// One of pull-request-edits.js's kinds, with its own fields and nothing else.
const EDIT_PARAMS: Check = (v) => isPlainObject(v) && (v.remote === undefined || v.remote === null || isRemote(v.remote)) && !fieldsOf(checkParams(v)).error;

allow('get-pull-requests', [isId, isPath, LIST_OPTS]);
allow('get-pull-requests-page', [isId, isPath, PAGE_OPTS]);
allow('get-pull-request-files', [isId, isPath, FILES_OPTS]);
allow('run-pull-request-action', [isId, isPath, ACTION_PARAMS]);
allow('get-pull-request-conversation', [isId, isPath, CONVERSATION_OPTS]);
allow('get-pull-request-commits', [isId, isPath, NUMBER_OPTS]);
allow('get-pull-request-commit-files', [isId, isPath, COMMIT_OPTS]);
allow('get-pull-request-file-diff', [isId, isPath, FILE_DIFF_OPTS]);
allow('get-pull-request-checks', [isId, isPath, NUMBER_OPTS]);
allow('get-pull-request-job-log', [isId, isPath, LOG_OPTS]);
allow('get-pull-request-viewed', [isId, isPath, NUMBER_OPTS]);
allow('get-pull-request-texts', [isId, isPath, TEXTS_OPTS]);
allow('get-overlapping-pulls', [isId, isPath, OVERLAP_OPTS]);
allow('get-pull-conflicts', [isId, isPath, CONFLICT_OPTS]);
allow('resolve-pull-conflicts', [isId, isPath, RESOLVE_OPTS]);
allow('get-pull-request-branches', [isId, isPath, BRANCH_OPTS]);
allow('get-pull-request-candidates', [isId, isPath, CANDIDATE_OPTS]);
allow('render-pull-request-markdown', [isId, isPath, MARKDOWN_OPTS]);
allow('edit-pull-request', [isId, isPath, EDIT_PARAMS]);
