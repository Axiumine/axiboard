// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Made-up speech engines and local models, and what a row of Settings › Voice is pressed with.
import assert from 'node:assert/strict';
import type { LocalModelState, ShownModel } from '../../../../src/common/ipc/local-model-api';
import type { ShownSpeechEngine, SpeechEngines } from '../../../../src/common/ipc/listening-api';
import { createPreferences } from '../../../src/ui/preferences';
import type { PressDeps, SettingRow } from '../../../src/views/settings/rows';
import type { FakeLink } from '../../support/fake-link';
import { answering } from './fixtures';

export const engine = (more: Partial<ShownSpeechEngine> = {}): ShownSpeechEngine => ({
  id: 'one',
  name: 'Parakeet',
  state: 'missing',
  bytes: 0,
  totalBytes: 740e6,
  error: null,
  files: [],
  license: { name: 'CC-BY 4.0', url: 'https://example.org/licence', credit: 'Made by NVIDIA', page: 'https://example.org/model' },
  isBest: false,
  isSuggested: false,
  isUsed: false,
  ...more,
});

export const speech = (engines: readonly ShownSpeechEngine[], more: Partial<SpeechEngines> = {}): SpeechEngines => ({ unavailable: null, engines: [...engines], detector: null, prepared: null, ...more });

export const model = (name: string, more: Partial<ShownModel> = {}): ShownModel => ({ name, bytes: 3e9, isInstalled: true, about: '', files: [], ...more });

export const modelState = (more: Partial<LocalModelState> = {}): LocalModelState => ({ isRunning: true, chosen: 'small', models: [model('small')], download: null, problem: null, ...more });

export const rowOf = (rows: readonly SettingRow[], id: string): SettingRow => rows.find((row) => row.id === id) ?? assert.fail(`${id} is not in ${rows.map((row) => row.id).join(', ')}`);

/** Presses a row, the dialogs answering `replies`; `shown` is what they asked and `notices` what was said. */
export async function press(row: SettingRow, link: FakeLink, ...replies: (string | boolean | null)[]) {
  const answers = answering(...replies);
  const pressed: PressDeps = { link, dialogs: answers.dialogs, navigation: { open: () => undefined, close: () => undefined, follow: () => undefined }, preferences: createPreferences(null), copy: () => true };
  assert.ok(row.press, row.id);
  const note = await row.press(pressed);
  return { note, shown: answers.shown, notices: answers.notices };
}
