// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The computer's settings as they start, and the real dialogs answered by the test.
import type { GlobalSettingsInfo } from '@axiboard/shared/remote/dto-review';
import assert from 'node:assert/strict';
import { effectiveGlobalValues } from '@axiboard/shared/settings-model';
import type { Choice, Dialogs } from '../../../src/ui/contract';
import { createDialogHost } from '../../../src/ui/dialog-store';

const isInfo = (value: unknown): value is GlobalSettingsInfo => typeof value === 'object' && value !== null && 'values' in value && 'options' in value;

export function infoWith(values: Record<string, unknown> = {}, options: Record<string, unknown> = {}): GlobalSettingsInfo {
  const info: unknown = {
    values: { ...effectiveGlobalValues({}, {}), ...values },
    options: {
      harnesses: [
        { id: 'claude', label: 'Claude Code', enabled: true },
        { id: 'codex', label: 'Codex', enabled: true },
      ],
      shellProfiles: [{ id: 'zsh', name: 'zsh' }],
      terminalEngine: { engine: 'inside' },
      templatesDir: null,
      ...options,
    },
  };
  assert.ok(isInfo(info));
  return info;
}

export interface Shown {
  readonly title: string;
  readonly choices?: readonly Choice[];
  readonly initial?: string | undefined;
  readonly multiline?: boolean;
}

/** The dialogs of the shell, each answered with the next of `replies`; `shown` is what was asked. */
export function answering(...replies: (string | boolean | null)[]): { dialogs: Dialogs; shown: Shown[]; notices: string[] } {
  const host = createDialogHost();
  const shown: Shown[] = [];
  const notices: string[] = [];
  host.asked.subscribe(() => {
    const [asked] = host.asked.get();
    if (!asked) return;
    shown.push(asked);
    queueMicrotask(() => {
      const reply = replies.shift();
      if (asked.kind === 'confirm') asked.answer(reply === true);
      else asked.answer(typeof reply === 'string' ? reply : null);
    });
  });
  host.notice.subscribe(() => {
    const notice = host.notice.get();
    if (notice) notices.push(notice.text);
  });
  return { dialogs: host.dialogs, shown, notices };
}
