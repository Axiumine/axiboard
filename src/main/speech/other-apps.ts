// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The speech models that another app of this computer has already. They are used
// where they are, so that none is on the disk twice: the app never copies one,
// changes it or deletes it. FluidVoice, on a Mac, keeps two kinds: files of the
// same repositories as the catalog's, under the same names, and models in Apple's
// Core ML format, each in a folder of its own, which mac/speech runs.
import fs from 'node:fs';
import path from 'node:path';
import type { ModelFile, SpeechEngine } from './catalog';

/** Where another app keeps its models: `files` for those of the catalog, `coreMl` for those in folders, null where nothing runs them. */
export interface OtherApp {
  name: string;
  files: string;
  coreMl: string | null;
}

/** A model of another app. `at`: its file, or its folder. */
export interface Shared {
  app: string;
  at: string;
  bytes: number;
}

/** `folders`: the names its folder may have, which hold the same model. */
interface CoreMlEngine extends Omit<SpeechEngine, 'file'> {
  folders: readonly string[];
  note: string;
}
export type FoundEngine = CoreMlEngine & { shared: Shared };

export const otherAppsOf = (platform: string, home: string): OtherApp[] => (platform === 'darwin' ? [{ name: 'FluidVoice', files: path.join(home, 'Library/Caches/WhisperModels'), coreMl: path.join(home, 'Library/Application Support/FluidAudio/Models') }] : []);

const NOTE = 'macOS gets it ready the first time it is used, which takes up to a minute.';
const CC_BY = { name: 'CC-BY-4.0', url: 'https://creativecommons.org/licenses/by/4.0/' };

/** Those that were tried. They find the language by themselves, and take no words of the user's. */
export const CORE_ML_ENGINES: readonly CoreMlEngine[] = [
  {
    id: 'fluidvoice-parakeet-v3',
    name: 'Parakeet v3',
    folders: ['parakeet-tdt-0.6b-v3-coreml', 'parakeet-tdt-0.6b-v3'],
    license: { ...CC_BY, credit: 'Parakeet TDT 0.6B v3 by NVIDIA, converted to Core ML by FluidInference', page: 'https://huggingface.co/FluidInference/parakeet-tdt-0.6b-v3-coreml' },
    bestOn: null,
    languageCode: () => undefined,
    note: NOTE,
  },
  {
    id: 'fluidvoice-parakeet-pro',
    name: 'Fluid Parakeet Pro',
    folders: ['fluid-parakeet-pro-coreml'],
    license: { ...CC_BY, credit: 'Fluid Parakeet Pro by FluidVoice, from Parakeet v3 by NVIDIA and Parakeet Ultra by Moondream', page: 'https://github.com/altic-dev/FluidVoice' },
    bestOn: null,
    languageCode: () => undefined,
    note: NOTE,
  },
];

/** What a folder with a model has, each line one of these. */
const PARTS = [['Preprocessor.mlmodelc'], ['Encoder.mlmodelc'], ['Decoder.mlmodelc'], ['JointDecisionv3.mlmodelc', 'JointDecision.mlmodelc'], ['parakeet_v3_vocab.json', 'parakeet_vocab.json']];

/** What a folder takes on the disk; 0 for one that is not there, may not be read, or changes meanwhile. */
export function bytesIn(folder: string): number {
  try {
    const entries = fs.readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
    return entries.reduce((sum, { parentPath, name }) => sum + fs.lstatSync(path.join(parentPath, name)).size, 0);
  } catch {
    return 0;
  }
}

/** The file of the catalog that another app has, by its name and its size, or null. */
export function sharedFile(apps: readonly OtherApp[], file: Pick<ModelFile, 'name' | 'bytes'>): Shared | null {
  for (const { name, files } of apps) {
    const at = path.join(files, file.name);
    try {
      const stat = fs.lstatSync(at);
      if (stat.isFile() && stat.size === file.bytes) return { app: name, at, bytes: file.bytes };
    } catch {
      /* it is not there, or may not be read */
    }
  }
  return null;
}

/** The Core ML models that other apps have, each once. */
export function foundEngines(apps: readonly OtherApp[]): FoundEngine[] {
  const isWhole = (at: string): boolean => PARTS.every((names) => names.some((name) => fs.existsSync(path.join(at, name))));
  return CORE_ML_ENGINES.flatMap((engine) => {
    const places = apps.flatMap(({ name, coreMl }) => (coreMl === null ? [] : engine.folders.map((folder) => ({ app: name, at: path.join(coreMl, folder) }))));
    const place = places.find(({ at }) => isWhole(at));
    return place ? [{ ...engine, shared: { ...place, bytes: bytesIn(place.at) } }] : [];
  });
}
