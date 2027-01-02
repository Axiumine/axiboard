// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Voice › Engine, as the desktop's: each speech model with its size, its licence and where its files are, to
// download, use or delete. Enter on one asks what to do. One that another app has is that app's to delete.
import type { SaveNote } from '@axiboard/shared/settings-fields';
import { deleteLoses, isComing, sizeText, stateText, stoppedText } from '@axiboard/shared/voice-setting-words';
import type { ShownSpeechEngine, SpeechEngines } from '../../../../src/common/ipc/listening-api';
import type { StoredFile } from '../../../../src/common/stored-file';
import type { Link } from '../../link/link';
import type { Choice, Dialogs } from '../../ui/contract';
import { plainText } from '../../ui/plain-text';
import type { PressDeps, SettingRow } from './rows';

type Act = 'download' | 'use' | 'delete' | 'cancel';

const DETECTOR = 'Finds when somebody speaks, for every engine. It goes when no engine is left.';

/** A file of a model: how much it takes, and where it is. */
export const fileLine = ({ path, bytes }: StoredFile): string => `${sizeText(bytes)}  ${plainText(path)}`;

/** What can be done with an engine now. */
function actsOf(engine: ShownSpeechEngine): readonly Act[] {
  const { state, isUsed, sharedBy } = engine;
  if (isComing(engine)) return ['cancel'];
  // Whatever is missing comes first, and that app is the one to delete it.
  if (sharedBy) return isUsed && state === 'ready' ? [] : ['use'];
  if (state !== 'ready') return state === 'missing' ? ['download'] : ['download', 'delete'];
  return isUsed ? ['delete'] : ['use', 'delete'];
}

function choiceOf(act: Act, { state, bytes, totalBytes, license }: ShownSpeechEngine): Choice {
  const words: Record<Act, Omit<Choice, 'id'>> = {
    download: { title: state === 'partial' ? 'Resume' : 'Download', detail: `${sizeText(totalBytes - bytes)} · ${license.name}` },
    use: { title: 'Use' },
    delete: { title: 'Delete…' },
    cancel: { title: 'Cancel the download' },
  };
  return { id: act, ...words[act] };
}

type Answered = Exclude<Act, 'cancel'>;

const ASKED: Record<Answered, (link: Link, id: string) => Promise<{ error: string | null }>> = {
  download: (link, id) => link.computer('download-speech-engine', id),
  use: (link, id) => link.computer('use-speech-engine', id),
  delete: (link, id) => link.computer('delete-speech-engine', id),
};

/** `isLast`: it is the only one that can be used, and it is. */
function askDelete(engine: ShownSpeechEngine, isLast: boolean, dialogs: Dialogs): Promise<boolean> {
  const without = isLast ? ' Without it there is no dictation.' : '';
  return dialogs.confirm({ title: `Delete ${plainText(engine.name)} from the computer?`, text: `${deleteLoses(engine)}${without}`, yes: 'Delete', danger: true });
}

async function run(act: Answered, id: string, link: Link): Promise<SaveNote | null> {
  const { error } = await ASKED[act](link, id);
  if (error !== null) return { error };
  return act === 'use' ? { saved: true } : null;
}

async function press(engine: ShownSpeechEngine, isLast: boolean, { link, dialogs }: PressDeps): Promise<SaveNote | null> {
  const acts = actsOf(engine);
  const picked = await dialogs.pick({ title: plainText(engine.name), choices: acts.map((act) => choiceOf(act, engine)) });
  const act = acts.find((one) => one === picked);
  if (act === undefined) return null;
  if (act === 'cancel') {
    await link.computer('cancel-speech-download', engine.id);
    return null;
  }
  if (act === 'delete' && !(await askDelete(engine, isLast, dialogs))) return null;
  return run(act, engine.id, link);
}

const marksOf = ({ isUsed, state, isSuggested, isBest }: ShownSpeechEngine): string[] => [isUsed && state === 'ready' ? 'In use' : '', isSuggested ? 'Suggested' : '', isBest ? 'Best for this computer' : ''];

function helpOf(engine: ShownSpeechEngine): string {
  const { note, sharedBy, license, files } = engine;
  const about = [sharedBy ? '' : (note ?? ''), `${license.credit}. Licence: ${license.name}, ${license.url}`, `About the model: ${license.page}`];
  return [...about, ...files.map(fileLine), stoppedText(engine) ?? ''].filter(Boolean).join('\n');
}

const row = (id: string, title: string, rest: Pick<SettingRow, 'help' | 'value' | 'kind' | 'press'>): SettingRow => ({ id: `engine:${id}`, tab: 'voice', section: 'Engine', title, ...rest });

function engineRow(engine: ShownSpeechEngine, isLast: boolean): SettingRow {
  const value = [stateText(engine), ...marksOf(engine)].filter(Boolean).join(' · ');
  const what: Pick<SettingRow, 'kind' | 'press'> = actsOf(engine).length ? { kind: 'action', press: (deps) => press(engine, isLast, deps) } : { kind: 'info' };
  return row(engine.id, plainText(engine.name), { value, help: helpOf(engine), ...what });
}

/** What there is on the disk beside the engines, for all of them. What a Mac makes of another app's is not here: a server is Linux. */
function detectorRows({ detector }: SpeechEngines): SettingRow[] {
  return detector ? [row('detector', 'Voice detector', { kind: 'info', value: fileLine(detector), help: `${DETECTOR}\n${fileLine(detector)}` })] : [];
}

/** None until they are read. */
export function engineRows(speech: SpeechEngines | null | undefined): SettingRow[] {
  if (!speech) return [];
  const { unavailable, engines } = speech;
  const ready = engines.filter(({ state }) => state === 'ready');
  const why = unavailable === null ? [] : [row('unavailable', 'Dictation', { kind: 'info', value: unavailable, help: unavailable })];
  return [...why, ...engines.map((engine) => engineRow(engine, ready.length === 1 && ready[0] === engine && engine.isUsed)), ...detectorRows(speech)];
}
