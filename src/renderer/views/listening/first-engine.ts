// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The microphone was asked for and there is no engine: who chose none gets the
// suggested one. It is downloaded and chosen here, and the microphone does not
// open by itself once it has come, as the user may be elsewhere by then.
import { sizeText } from '../../../common/size-text';
import { tellNews } from './dictation-news';

const NO_ENGINE = 'Download an engine first, in Settings › Voice.';

export async function bringFirstEngine(): Promise<void> {
  const { api } = window;
  const first = (await api.getListening())?.toDownload;
  if (!first) {
    tellNews(NO_ENGINE);
    return;
  }
  const { id, name, bytes } = first;
  tellNews(`${name} is being downloaded (${sizeText(bytes)}): it writes what you say. Dictate once it is here.`);
  const { error } = await api.downloadSpeechEngine(id);
  // One that was cancelled ends with no error.
  const isHere = (await api.getSpeech())?.engines.some((engine) => engine.id === id && engine.state === 'ready');
  tellNews(error ?? (isHere ? `${name} is here: you can dictate now.` : `The download of ${name} was cancelled.`));
}
