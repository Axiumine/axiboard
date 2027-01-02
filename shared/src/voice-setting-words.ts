// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the phone and the terminal of Axiboard Server say of the computer's speech engines and local models in
// Settings › Voice. Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { LocalModelDto, LocalModelsDto } from './remote/dto-local-model';
import type { SpeechEngineDto } from './remote/dto-speech';

/** '740 MB', '2.2 GB', as the computer writes them. */
const sizeText = (bytes: number): string => (bytes < 1e9 ? `${Math.round(bytes / 1e6)} MB` : `${Number((bytes / 1e9).toFixed(1))} GB`);

/** Whether a download of it is on. */
const isComing = ({ state }: SpeechEngineDto): boolean => state === 'waiting' || state === 'downloading' || state === 'checking';

/** Of a model that another app of the computer has: whose it is, and what is missing. */
function sharedText({ state, totalBytes, note }: SpeechEngineDto, { app, toDownload }: NonNullable<SpeechEngineDto['sharedBy']>): string {
  if (state !== 'ready' && state !== 'missing') return 'Getting the voice detector, which every engine needs…';
  const missing = toDownload > 0 ? `Only the voice detector is missing (${sizeText(toDownload)}): it comes when you press Use.` : '';
  return [`${sizeText(totalBytes)} on the computer, in the folder of ${app}. It is used from there, and nothing is copied.`, missing, note].filter(Boolean).join(' ');
}

/** Where an engine is, in the computer's words. */
function stateText(engine: SpeechEngineDto): string {
  const { state, bytes, totalBytes, sharedBy } = engine;
  if (sharedBy) return sharedText(engine, sharedBy);
  switch (state) {
    case 'waiting':
      return 'Waiting…';
    case 'downloading':
      return `${sizeText(bytes)} of ${sizeText(totalBytes)}`;
    case 'checking':
      return 'Checking what came…';
    case 'partial':
      return `${sizeText(bytes)} of ${sizeText(totalBytes)} downloaded`;
    case 'ready':
      return `${sizeText(totalBytes)} on the computer’s disk`;
    default:
      return `${sizeText(totalBytes)} to download`;
  }
}

/** Why its last download stopped. */
function stoppedText({ error }: SpeechEngineDto): string | null {
  if (!error) return null;
  const { needed, free, message } = error;
  if (needed === null || free === null) return message;
  return `There is not enough room on the computer’s disk: the download needs ${sizeText(needed)}, and ${sizeText(free)} are free.`;
}

/** What is lost when an engine is deleted, said before it is. */
const deleteLoses = ({ state, bytes }: SpeechEngineDto): string => (state === 'partial' ? `The ${sizeText(bytes)} that came are lost, and a download starts from the beginning.` : 'It can be downloaded again.');

/** How large a model is, or how far its download is. */
function modelSize({ name, bytes, isInstalled }: LocalModelDto, download: LocalModelsDto['download']): string {
  if (download?.name === name) return download.total > 0 ? `${sizeText(download.done)} of ${sizeText(download.total)}` : 'Starting…';
  return isInstalled ? `${sizeText(bytes)} on the computer’s disk` : `About ${sizeText(bytes)} to download`;
}

/** Why what the user asks in their own words is not understood now. */
function modelProblem(state: LocalModelsDto | undefined): string | null {
  if (!state) return null;
  // The computer's own words, which are of itself: also why it does not ask an Ollama that is elsewhere.
  if (state.problem) return `The computer says: ${state.problem}`;
  return state.isRunning ? null : 'Ollama does not answer on the computer. Dictation and the commands said word by word work without it.';
}

/** A try of the chosen model that it understood. */
const understoodText = ({ said, ms }: { readonly said: string; readonly ms: number }): string => `It understood “${said}” in ${Number((ms / 1000).toFixed(1))} s. Nothing was done.`;

export { sizeText, isComing, stateText, stoppedText, deleteLoses, modelSize, modelProblem, understoodText };
