// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The prompt improver for a paired phone: which of its channels a phone may
// call (remote-api.js), and the event it hears. prompt-improver.js and the
// shared model check every value again, so this file only checks the shape
// of each parameter. Parameters are positional, in the order of the IPC
// handlers in main.js.
//
// The app's other global settings, and CBM's, are in remote-settings.js
// (a phone may change them, Pre-launch Command, Projects Folder, permission
// mode and sandbox included: no new power, since a paired phone already types
// into terminals and starts sessions). The generic get-setting and
// set-setting stay desktop-only; the prompt improver's settings, improver
// prompt included, are edited through the two channels below.

import { allow, allowEvent } from './remote-api';
// The shared model is still a plain script (the page loads it too).
const { MODES, ENGINES, CLIS, MAX_PROMPT, MAX_TEMPLATE } = require('../../shared/src/prompt-improver-model') as {
  MODES: string[]; ENGINES: string[]; CLIS: string[]; MAX_PROMPT: number; MAX_TEMPLATE: number;
};

type Check = (v: unknown) => boolean;

const isString = (max: number): Check => v => typeof v === 'string' && v.length > 0 && v.length <= max;
const isText = (max: number): Check => v => typeof v === 'string' && v.length <= max;
const isId = isString(200);
const isBool: Check = v => typeof v === 'boolean';
const isInt = (min: number, max: number): Check => v => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
const optional = (check: Check): Check => v => v === undefined || v === null || check(v);
const isPlainObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const oneOf = (values: unknown[]): Check => v => values.includes(v);
const fields = (checks: Record<string, Check>, required: string[] = []): Check => v => isPlainObject(v)
  && required.every(key => v[key] !== undefined)
  && Object.keys(v).every(key => Object.hasOwn(checks, key) && checks[key]!(v[key]));

const IMPROVE_OPTIONS = fields({ mode: oneOf(MODES), runtime: oneOf(CLIS) });
const SETTINGS_PATCH = fields({
  enabled: isBool,
  confirm: isBool,
  engine: oneOf(ENGINES),
  context: oneOf(MODES),
  recentTurns: isInt(0, 20),
  timeoutSec: isInt(20, 600),
  models: fields({ claude: isText(120), codex: isText(120), opencode: isText(120) }),
  template: v => v === null || isText(MAX_TEMPLATE)(v),
});

allow('improve-prompt', [isId, isString(MAX_PROMPT), optional(IMPROVE_OPTIONS)]);
allow('cancel-prompt-improvement', [isId]);
allow('get-prompt-improver-settings', []);
allow('set-prompt-improver-settings', [SETTINGS_PATCH]);
allowEvent('prompt-improver-settings-changed');
