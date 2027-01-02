// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The box that asks for a star on GitHub, without its looks (StarBox.tsx): what it counts is kept in this page's storage.
import { REPOSITORY_URL } from '../../../common/repository';
import { StarPrompt as Prompt, type StarPromptDeps as PromptDeps } from '../../../../shared/src/star-prompt';

const STORAGE_KEY = 'starBox';

export interface StarPromptDeps extends Pick<PromptDeps, 'ask' | 'show'> {
  open: (url: string) => void;
}

function load(): unknown {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
  } catch {
    return null;
  }
}

function save(state: unknown): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* a full storage: counted again next time */
  }
}

export class StarPrompt extends Prompt {
  constructor({ ask, show, open }: StarPromptDeps) {
    super({
      ask,
      show,
      load,
      save,
      open: () => {
        open(REPOSITORY_URL);
      },
    });
  }
}
