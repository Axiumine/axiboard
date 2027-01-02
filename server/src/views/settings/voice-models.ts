// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Voice › Commands, as the desktop's: the models that Ollama has on this computer and those that are offered,
// each with where its files are, a download, and a try of the chosen one in which nothing is done.
import type { SaveNote } from '@axiboard/shared/settings-fields';
import { modelProblem, modelSize, understoodText } from '@axiboard/shared/voice-setting-words';
import type { LocalModelState, ShownModel } from '../../../../src/common/ipc/local-model-api';
import type { Choice } from '../../ui/contract';
import { plainText } from '../../ui/plain-text';
import type { PressDeps, SettingRow } from './rows';
import { noted, saveGlobal } from './store';
import { fileLine } from './voice-engines';

type Act = 'download' | 'use' | 'none' | 'cancel';

const GET = 'Get it at https://ollama.com/download. Enter looks again.';
const TRY_HELP = 'A command given to the chosen model, in which nothing is done.';
const SLOW = 'The first time it takes longer: the model is read into the memory…';

const TITLES: Record<Act, string> = { download: 'Download', use: 'Use', none: 'Use none', cancel: 'Cancel the download' };

function actsOf({ name, isInstalled }: ShownModel, { download, isRunning, chosen }: LocalModelState): readonly Act[] {
  if (download?.name === name) return ['cancel'];
  const isUsed = name === chosen;
  const acts: readonly (Act | false)[] = [!isInstalled && isRunning && download === null && 'download', isInstalled && !isUsed && 'use', isUsed && 'none'];
  return acts.filter((act): act is Act => act !== false);
}

const chooses = (name: string, { link }: PressDeps): Promise<SaveNote> => noted(() => saveGlobal(link, { voiceModel: name }));

/** What each act does; a download answers when it is over, and what went wrong is then in the state. */
const RUN: Record<Act, (name: string, deps: PressDeps) => Promise<SaveNote | null>> = {
  download: async (name, { link }) => {
    await link.computer('download-local-model', name);
    return null;
  },
  cancel: async (_name, { link }) => {
    await link.computer('cancel-local-model-download');
    return null;
  },
  use: chooses,
  none: (_name, deps) => chooses('', deps),
};

async function press({ name }: ShownModel, acts: readonly Act[], deps: PressDeps): Promise<SaveNote | null> {
  const choices: Choice[] = acts.map((act) => ({ id: act, title: TITLES[act] }));
  const picked = await deps.dialogs.pick({ title: plainText(name), choices });
  const act = acts.find((one) => one === picked);
  return act === undefined ? null : RUN[act](name, deps);
}

const row = (id: string, title: string, rest: Pick<SettingRow, 'help' | 'value' | 'kind' | 'press'>): SettingRow => ({ id: `model:${id}`, tab: 'voice', section: 'Commands', title, ...rest });

function modelRow(model: ShownModel, state: LocalModelState): SettingRow {
  const { name, about, isInstalled, files } = model;
  const value = [modelSize(model, state.download), name === state.chosen && isInstalled ? 'In use' : ''].filter(Boolean).join(' · ');
  const acts = actsOf(model, state);
  const what: Pick<SettingRow, 'kind' | 'press'> = acts.length ? { kind: 'action', press: (deps) => press(model, acts, deps) } : { kind: 'info' };
  return row(name, plainText(name), { value, help: [about, ...files.map(fileLine)].filter(Boolean).join('\n'), ...what });
}

/** Why the model does not serve now; Enter reads it again, as Ollama may have been started meanwhile. */
function problemRows(state: LocalModelState): SettingRow[] {
  const problem = modelProblem(state);
  if (problem === null) return [];
  const help = state.isRunning ? problem : `${problem}\n${GET}`;
  return [row('problem', 'Ollama', { kind: 'action', value: problem, help, press: () => Promise.resolve(null) })];
}

async function tryIt({ link, dialogs }: PressDeps): Promise<SaveNote | null> {
  dialogs.notice(SLOW);
  const done = await link.computer('try-local-model');
  if (!done) return null;
  if (!done.ok) return { error: done.error };
  dialogs.notice(understoodText(done));
  return null;
}

function tryRows({ isRunning, chosen, problem, download }: LocalModelState): SettingRow[] {
  const canTry = isRunning && chosen !== '' && problem === null && download === null;
  return canTry ? [row('try', 'Try the model', { kind: 'action', value: '', help: TRY_HELP, press: tryIt })] : [];
}

/** None until they are read. */
export function modelRows(state: LocalModelState | null | undefined): SettingRow[] {
  if (!state) return [];
  return [...problemRows(state), ...state.models.map((model) => modelRow(model, state)), ...tryRows(state)];
}
