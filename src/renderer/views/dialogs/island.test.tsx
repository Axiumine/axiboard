// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The publisher of testing/page-names/views/dialogs/island.ts puts every global legacy/dialogs.js and
// legacy/session-config-form.js defined that other pages call on window.
import { afterEach, describe, expect, test } from 'vitest';
import { installDialogs } from '../../../../testing/page-names/views/dialogs/island';
import { mountSessionConfigForm } from '../session-config-form/SessionConfigForm';
import { unchecked } from '../../../../testing/stand-in';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireShell } from '../../app/wire/shell';
import { wireTerminal } from '../../app/wire/terminal';

wireProjectPage();
wireShell();
wireTerminal();

const NAMES = ['resolveDefaultSessionOptions', 'forkSession', 'showNewSessionPopover', 'openRawTerminalSession', 'launchTerminalSession', 'runtimeLabel', 'showNewSessionDialog', 'showResumeSessionDialog', 'showAddProjectDialog'];

describe('dialogs island', () => {
  afterEach(() => {
    for (const name of [...NAMES, 'SessionConfigForm']) Reflect.deleteProperty(window, name);
  });

  test('publishes the legacy global names as functions', () => {
    installDialogs();
    for (const name of NAMES) expect(typeof Reflect.get(window, name), name).toBe('function');
    expect(Reflect.get(window, 'SessionConfigForm')).toHaveProperty('mount', mountSessionConfigForm);
  });

  test('runtimeLabel names the CLIs as the legacy one did', () => {
    installDialogs();
    const label = unchecked<(runtime?: string | null) => string>(Reflect.get(window, 'runtimeLabel'));
    expect([label('claude'), label('codex'), label('opencode'), label(undefined)]).toEqual(['Claude', 'Codex', 'OpenCode', 'Claude']);
  });
});
