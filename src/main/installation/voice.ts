// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The voice in the check of the installation: the dictation engine, the microphone and Ollama, for the commands in the
// user's own words. The voice is off until the user turns it on, so what is missing is a problem only for who uses it.
// Nothing is started or asked for here: no engine, no permission, no model in the memory.
import { sizeText } from '../../common/size-text';
import type { InstallationFinding } from '../../../shared/src/installation';
import { wordsFor } from '../listening/access';
import { isOffered } from '../local-model/catalog';
import type { Ollama } from '../local-model/ollama';
import { ModelProblem, type ProblemCode } from '../local-model/problem';
import { speechLibraryPackage } from '../speech/library-file';
import type { SpeechAtRest } from '../speech/service';
import { withCommand, type Computer } from './commands';
import type { PartCheck } from './service';
import { versionIn } from './versions';

export interface VoiceDeps {
  computer: Computer;
  /** The native library that runs the engines is in the app. */
  hasSpeechLibrary: () => boolean;
  speechAtRest: () => SpeechAtRest;
  /** Free where the engines are kept. */
  freeSpeechBytes: () => number;
  /** As Settings › Voice has them. `isModelChosen`: the user chose the model, which is otherwise the one the app offers. */
  choices: () => { engine: string; isAlwaysListening: boolean; model: string; isModelChosen: boolean };
  /** What macOS or Windows says of the microphone, which asks nobody. */
  microphoneAccess: () => string;
  ollama: Pick<Ollama, 'running' | 'abilitiesOf'>;
}

type Resting = SpeechAtRest['engines'][number];

const AGAIN = 'Installing Axiboard again may repair it.';
const IN_SETTINGS = 'in Settings › Voice';
const NO_ENGINE_HERE: InstallationFinding = { state: 'unavailable', text: 'There is no dictation engine for this kind of computer.' };

const isMade = ({ platform, arch }: Computer): boolean => speechLibraryPackage(platform, arch) !== null;

/** An engine is on this computer, or the user chose what needs one. */
function isUsed({ speechAtRest, choices }: VoiceDeps): boolean {
  const { engine, isAlwaysListening } = choices();
  return isAlwaysListening || engine !== '' || speechAtRest().engines.some(({ state }) => state === 'ready');
}

/** The models that another app has are there to use, with nothing to download but the voice detector; '' when there are none. */
function ofOthers(engines: readonly Resting[]): string {
  const shared = engines.flatMap(({ name, sharedBy }) => (sharedBy ? [{ name, app: sharedBy.app }] : []));
  const first = shared.at(0);
  return first ? ` ${first.app} has ${shared.map(({ name }) => name).join(', ')} on this computer: use it from there, ${IN_SETTINGS}.` : '';
}

/** Whether there is room for what is still to come. */
const roomFor = (bytes: number, free: number): string => (free < bytes ? ` Only ${sizeText(free)} is free on its disk.` : '');

/** No engine is chosen, and the first dictation brings one. */
function bringsFirst({ name, bytes }: NonNullable<SpeechAtRest['first']>, engines: readonly Resting[], free: number): InstallationFinding {
  return { state: 'optional', text: `No engine is chosen yet: the first dictation downloads ${name}, which takes ${sizeText(bytes)}.${roomFor(bytes, free)}${ofOthers(engines)}` };
}

/** No engine yet, and none that comes by itself: what the best one takes. */
function noEngine(best: Resting | undefined, engines: readonly Resting[], free: number): InstallationFinding {
  const others = ofOthers(engines);
  if (others) return { state: 'optional', text: `No engine is chosen yet.${others}` };
  const size = best ? ` ${best.name}, the best for this computer, takes ${sizeText(best.totalBytes)}.${roomFor(best.totalBytes, free)}` : '';
  return { state: 'optional', text: `No engine is downloaded. Dictation needs one: choose it ${IN_SETTINGS}.${size}` };
}

/** A download that is under way or did not end, or null. */
function downloadOf(engines: readonly Resting[]): InstallationFinding | null {
  const running = engines.find(({ state }) => state === 'waiting' || state === 'downloading' || state === 'checking');
  if (running) return { state: 'optional', text: `${running.name} is being downloaded.` };
  const full = engines.find(({ error }) => error?.code === 'disk-full');
  if (full?.error) {
    const { needed, free } = full.error;
    const room = needed !== null && free !== null ? `: it needs ${sizeText(needed)}, and ${sizeText(free)} is free` : '';
    return { state: 'fix', text: `The disk is full, so the download of ${full.name} stopped${room}.` };
  }
  const stopped = engines.find(({ state }) => state === 'partial');
  return stopped ? { state: 'optional', text: `The download of ${stopped.name} stopped before its end. Start it again ${IN_SETTINGS}: it goes on from where it was.` } : null;
}

/** Nobody chose an engine or needs one now: what there is to do, or null when somebody does. */
function notChosen(deps: VoiceDeps, inUse: Resting | undefined): InstallationFinding | null {
  const { engines, first } = deps.speechAtRest();
  if (first && !deps.choices().isAlwaysListening) return bringsFirst(first, engines, deps.freeSpeechBytes());
  return isUsed(deps) ? null : noEngine(inUse, engines, deps.freeSpeechBytes());
}

function checkDictation(deps: VoiceDeps): InstallationFinding {
  if (!isMade(deps.computer)) return NO_ENGINE_HERE;
  if (!deps.hasSpeechLibrary()) return { state: isUsed(deps) ? 'fix' : 'optional', text: `The library that runs the engines is not in Axiboard. ${AGAIN}` };
  const { engines, used } = deps.speechAtRest();
  const inUse = engines.find(({ id }) => id === used);
  if (inUse?.state === 'ready') return { state: 'ok', text: `${inUse.name} is ready. It takes ${sizeText(inUse.totalBytes)} on the disk.` };
  const toDo = downloadOf(engines) ?? notChosen(deps, inUse);
  if (toDo) return toDo;
  if (inUse) return { state: 'fix', text: `${inUse.name} is the engine in use, and is not on this computer. Download it ${IN_SETTINGS}, or use another one there.` };
  const ready = engines.filter(({ state }) => state === 'ready').map(({ name }) => name);
  return { state: 'unknown', text: `On this computer: ${ready.join(', ')}. Which engine is used is known once the microphone opens.` };
}

const SYSTEMS: Readonly<Record<string, string>> = { darwin: 'macOS', win32: 'Windows' };

function checkMicrophone(deps: VoiceDeps): InstallationFinding {
  const { computer, microphoneAccess } = deps;
  if (!isMade(computer)) return NO_ENGINE_HERE;
  const system = SYSTEMS[computer.platform];
  if (!system) return { state: 'ok', text: 'Linux asks for no permission to use it.' };
  switch (microphoneAccess()) {
    case 'granted':
      return { state: 'ok', text: `${system} lets Axiboard use it.` };
    case 'not-determined':
      return { state: 'optional', text: `${system} asks you the first time you open it.` };
    case 'denied':
    case 'restricted':
      return { state: isUsed(deps) ? 'fix' : 'optional', text: wordsFor('denied', computer.platform) };
    default:
      return { state: 'unknown', text: `${system} does not say whether Axiboard may use it.` };
  }
}

/** What the user can do something about; of anything else nothing is known. */
const TO_PUT_RIGHT: ReadonlySet<ProblemCode> = new Set<ProblemCode>(['offline', 'elsewhere', 'cloud', 'on-disk', 'missing', 'no-tools']);

type Copy = Pick<InstallationFinding, 'version' | 'source'>;

/** What there is to say of a model that cannot be asked. */
function modelProblem({ code, forUser }: ModelProblem, copy: Copy, { model, isModelChosen }: ReturnType<VoiceDeps['choices']>): InstallationFinding {
  if (!TO_PUT_RIGHT.has(code)) return { state: 'unknown', ...copy, text: forUser };
  // The name of a model of the user's own stays theirs.
  const command = code === 'missing' && isOffered(model) ? `ollama pull ${model}` : undefined;
  if (isModelChosen) return withCommand({ state: 'fix', ...copy, text: forUser }, command);
  return withCommand({ state: 'optional', ...copy, text: `${forUser} Without it, dictation and the commands said word by word still work.` }, command);
}

async function checkOllama({ ollama, choices }: VoiceDeps): Promise<InstallationFinding> {
  const chosen = choices();
  if (chosen.model === '') return { state: 'optional', text: `No model is chosen ${IN_SETTINGS}, so only the commands said word by word work.` };
  let copy: Copy = {};
  try {
    const running = await ollama.running();
    if (!running) return modelProblem(new ModelProblem('offline', 'Ollama does not answer'), copy, chosen);
    const version = versionIn(running.version);
    copy = { source: 'installed', ...(version !== undefined && { version }) };
    const { callsTools } = await ollama.abilitiesOf(chosen.model);
    if (!callsTools) return modelProblem(new ModelProblem('no-tools', 'The model cannot call tools'), copy, chosen);
    return { state: 'ok', ...copy, text: 'It runs on this computer, and has the model for your commands.' };
  } catch (err) {
    if (err instanceof ModelProblem) return modelProblem(err, copy, chosen);
    throw err;
  }
}

export const voiceParts = (deps: VoiceDeps): PartCheck[] => [
  { id: 'dictation', label: 'Dictation engine', check: () => checkDictation(deps) },
  { id: 'microphone', label: 'Microphone', check: () => checkMicrophone(deps) },
  { id: 'ollama', label: 'Commands in your own words (Ollama)', check: () => checkOllama(deps) },
];
