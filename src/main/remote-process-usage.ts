// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Task Manager for a paired phone: which of its channels a phone may call
// (remote-api.js). main.js looks up every root pid itself from the session or
// task an owner names (ownerRootPid), and a kill only reaches a process still
// in that tree, so this file only checks the shape of each parameter.
// Parameters are positional, in the order of the IPC handlers in main.js.
//
// A paired phone can already stop sessions and run any command in a terminal,
// so stopping or killing what a session started gives it nothing new.

import { allow } from './remote-api';

const isString = (max: number) => (v: unknown): boolean => typeof v === 'string' && v.length > 0 && v.length <= max;
const isPlainObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * A session ({ kind: 'session', id }) or a running task ({ kind: 'task',
 * projectPath, label }), and nothing else: the phone sends back only what
 * names the owner, not the measurements it was given.
 */
function isOwner(v: unknown): boolean {
  if (!isPlainObject(v)) return false;
  const keys = Object.keys(v).sort().join(',');
  if (v.kind === 'session') return keys === 'id,kind' && isString(500)(v.id);
  if (v.kind === 'task') return keys === 'kind,label,projectPath' && isString(4096)(v.projectPath) && isString(500)(v.label);
  return false;
}

const isPid = (v: unknown): boolean => Number.isInteger(v) && (v as number) > 0 && (v as number) < 2 ** 31;
const isOptionalBool = (v: unknown): boolean => v === undefined || v === null || typeof v === 'boolean';

allow('get-process-usage');
allow('get-project-disk-usage', [isOptionalBool]);
allow('stop-owner', [isOwner]);
allow('kill-owned-process', [isOwner, isPid, isOptionalBool]);
allow('force-stop-owner', [isOwner]);

export { isOwner };
