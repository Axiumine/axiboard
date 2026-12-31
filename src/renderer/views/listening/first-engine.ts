// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The microphone was asked for and there is no engine: who chose none gets the
// suggested one, which is downloaded and chosen here.
import { sizeText } from '../../../common/size-text';
import { tellNews } from './dictation-news';

const NO_ENGINE = 'Download an engine first, in Settings › Voice.';
/** How often the download is looked at: only the main window is told of it. */
const LOOK_MS = 500;
/** Until the microphone knows of an engine that has come, at most. */
const TRIES = 20;
const BETWEEN_TRIES_MS = 100;

/** An engine that is on its way. */
export interface ComingEngine {
  id: string;
  name: string;
  bytes: number;
  totalBytes: number;
}

/** `news`: what to tell of it. */
export interface Brought {
  isHere: boolean;
  news: string;
}

const after = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** The microphone looks for its engine again a moment after one has come. */
async function untilKnown(): Promise<void> {
  for (let turn = 0; turn < TRIES; turn += 1) {
    if ((await window.api.getListening())?.hasEngine) return;
    await after(BETWEEN_TRIES_MS);
  }
}

/** Downloads it; `onComing` is told how far it is. */
export async function fetchFirstEngine(onComing: (engine: ComingEngine) => void): Promise<Brought> {
  const { api } = window;
  const first = (await api.getListening())?.toDownload;
  if (!first) return { isHere: false, news: NO_ENGINE };
  const { id, name, bytes: totalBytes } = first;
  onComing({ id, name, bytes: 0, totalBytes });
  const look = async () => (await api.getSpeech())?.engines.find((one) => one.id === id);
  const watch = setInterval(() => {
    void look().then((engine) => {
      if (engine) onComing({ id, name, bytes: engine.bytes, totalBytes });
    });
  }, LOOK_MS);
  const { error } = await api.downloadSpeechEngine(id).finally(() => {
    clearInterval(watch);
  });
  if (error !== null) return { isHere: false, news: error };
  // One that was cancelled ends with no error.
  if ((await look())?.state !== 'ready') return { isHere: false, news: `The download of ${name} was cancelled.` };
  await untilKnown();
  return { isHere: true, news: `${name} is here: you can dictate now.` };
}

/** The same with no bar to show it in. The microphone does not open by itself after: nobody holds its keys any more. */
export async function bringFirstEngine(): Promise<void> {
  let isTold = false;
  const { news } = await fetchFirstEngine(({ name, totalBytes }) => {
    if (!isTold) tellNews(`${name} is being downloaded (${sizeText(totalBytes)}): it writes what you say. Dictate once it is here.`);
    isTold = true;
  });
  tellNews(news);
}
