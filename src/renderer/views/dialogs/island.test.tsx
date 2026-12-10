// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The publisher of testing/page-names/views/dialogs/island.ts puts every global legacy/dialogs.js and
// legacy/session-config-form.js defined that other pages call on window.
import { afterEach, describe, expect, test } from 'vitest';
import { installDialogs } from '../../../../testing/page-names/views/dialogs/island';
import { mountSessionConfigForm } from '../session-config-form/SessionConfigForm';

const NAMES = [
  'resolveDefaultSessionOptions', 'forkSession', 'showNewSessionPopover', 'openRawTerminalSession', 'launchTerminalSession',
  'runtimeLabel', 'showNewSessionDialog', 'showResumeSessionDialog', 'showAddProjectDialog',
];

describe('dialogs island', () => {
  afterEach(() => {
    for (const name of [...NAMES, 'SessionConfigForm']) delete (window as unknown as Record<string, unknown>)[name];
  });

  test('publishes the legacy global names as functions', () => {
    installDialogs();
    const page = window as unknown as Record<string, unknown>;
    for (const name of NAMES) expect(typeof page[name], name).toBe('function');
    expect((page.SessionConfigForm as { mount: unknown }).mount).toBe(mountSessionConfigForm);
  });

  test('runtimeLabel names the CLIs as the legacy one did', () => {
    installDialogs();
    const label = (window as unknown as { runtimeLabel(runtime?: string | null): string }).runtimeLabel;
    expect([label('claude'), label('codex'), label('opencode'), label(undefined)]).toEqual(['Claude', 'Codex', 'OpenCode', 'Claude']);
  });
});
