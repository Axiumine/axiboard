// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The installers of the Commands palette and the use of the skills, for a paired
// device. An install runs programs on this computer, so a device only names an
// entry of the list: it cannot add or change one, nor write the install prompt
// (save-installer, the prompt's setting, the files of the list stay with the
// computer's windows).
import type { InstallersIpcModule } from './installers/types';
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
allow('restore-default-installers');
allow('set-installer-settings', [
  fields({
    confirm: isBool,
    scope: oneOf('recommended', 'user', 'project'),
    engine: oneOf('session', 'claude', 'codex', 'opencode'),
    timeoutMin: isInt(2, 60),
  }),
]);
allow('get-skill-usage', [isId, optional(isString(40))], { run: (_device: unknown, sessionId: string, runtime?: string) => skillUsageForDevice(sessionId, runtime) });
allowEvent('installers-changed');
