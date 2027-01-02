// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Voice tab in the desktop's order: the engines and the language, the local models, and what is done without asking,
// with all of it turned on or off at once.
import type { SaveNote } from '@axiboard/shared/settings-fields';
import type { LocalModelState } from '../../../../src/common/ipc/local-model-api';
import type { SpeechEngines } from '../../../../src/common/ipc/listening-api';
import type { PressDeps, SettingRow } from './rows';
import { noted, saveGlobal } from './store';
import { engineRows } from './voice-engines';
import { modelRows } from './voice-models';

export interface VoiceSources {
  readonly speech?: SpeechEngines | null | undefined;
  readonly localModel?: LocalModelState | null | undefined;
}

const WITHOUT_ASKING = 'Without asking';
const ALL_HELP = 'Axiboard asks before it does any of these. What you turn on is done as soon as you say it, also when it was misheard. Reading and finding never ask.';
const EVERY = 'Everything listed here, what cannot be undone too, is done as soon as you say it, also when it was misheard.';

/** Saves every switch of the section as `on`. Turning them all on asks first. */
async function setAll(keys: readonly string[], on: boolean, { link, dialogs }: PressDeps): Promise<SaveNote | null> {
  if (on && !(await dialogs.confirm({ title: 'Allow all of it without asking?', text: EVERY, yes: 'Allow all', danger: true, allows: true }))) return null;
  return noted(() => saveGlobal(link, Object.fromEntries(keys.map((key) => [key, on]))));
}

const allRow = (id: string, title: string, press: NonNullable<SettingRow['press']>): SettingRow => ({ id: `voice:${id}`, tab: 'voice', section: WITHOUT_ASKING, title, help: ALL_HELP, value: '', kind: 'action', press });

function allRows(switches: readonly SettingRow[]): SettingRow[] {
  const keys = switches.map(({ id }) => id);
  const on = switches.filter(({ value }) => value === 'On').length;
  const allow = on < keys.length ? [allRow('allow-all', 'Allow all', (deps) => setAll(keys, true, deps))] : [];
  const ask = on > 0 ? [allRow('always-ask', 'Always ask', (deps) => setAll(keys, false, deps))] : [];
  return [...allow, ...ask];
}

/** `settings` are the rows of the catalog, which has the language and the switches. */
export function voiceRows(settings: readonly SettingRow[], { speech, localModel }: VoiceSources): SettingRow[] {
  const language = settings.filter(({ section }) => section === 'Engine');
  const switches = settings.filter(({ section }) => section === WITHOUT_ASKING);
  return [...engineRows(speech), ...language, ...modelRows(localModel), ...allRows(switches), ...switches];
}
