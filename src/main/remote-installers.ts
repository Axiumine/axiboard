// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The installers of the Commands palette and the use of the skills, for a paired
// device. A paired device does with the list what the computer's windows do: an
// entry is checked here and again by the store (common/installers/model.ts), and
// installing one still asks first. The files of the list cross as their text.
import type { InstallersIpcModule } from './installers/types';
import { MAX_DESCRIPTION, MAX_URL } from '../common/installers/model';
import { MAX_TEMPLATE } from '../common/installers/prompt';
import { skillUsageForDevice } from './ipc/commands';
import { allow, allowEvent } from './remote-api';
import { fields, isBool, isInt, isString, oneOf, optional } from './remote-checks';

const isId = isString(200);
const isCli = oneOf('claude', 'codex', 'opencode');

// eslint-disable-next-line @typescript-eslint/no-require-imports -- CommonJS, as main loads it
const installers = (): InstallersIpcModule => require('./installers/ipc') as InstallersIpcModule;

allow('get-installers', [], { run: () => installers().installersForDevice() });
allow('get-installer-prompt', [isId, isCli], { run: (_device: unknown, id: string, cli: string) => installers().installerPrompt(id, cli) });
allow('run-installer', [isId, fields({ sessionId: isId, cli: isString(40) }, ['sessionId', 'cli'])]);
allow('cancel-installer', [isId]);
allow('delete-installer', [isId]);
const isText =
  (max: number) =>
  (v: unknown): boolean =>
    typeof v === 'string' && v.length <= max;
allow('save-installer', [optional(isId), fields({ url: isText(MAX_URL + 100), description: isText(MAX_DESCRIPTION + 100), category: isText(200) }, ['url', 'description', 'category'])]);
allow('export-installers-text', [], { run: () => installers().exportTextForDevice() });
allow('import-installers-text', [isText(1_000_000)], { run: (_device: unknown, text: string) => installers().importTextFromDevice(text) });
allow('restore-default-installers');
allow('set-installer-settings', [
  fields({
    confirm: isBool,
    scope: oneOf('recommended', 'user', 'project'),
    engine: oneOf('session', 'claude', 'codex', 'opencode'),
    timeoutMin: isInt(2, 60),
    template: optional(isText(MAX_TEMPLATE)),
  }),
]);
allow('get-skill-usage', [isId, optional(isString(40))], { run: (_device: unknown, sessionId: string, runtime?: string) => skillUsageForDevice(sessionId, runtime) });
allowEvent('installers-changed');
