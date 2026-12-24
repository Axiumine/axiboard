// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The user's yes before anything of theirs goes to a model that is not on this
// computer. It is asked once for each CLI, and what was answered with a yes is
// kept; a no is for that time only.

import type { VoiceThinker } from '../../common/ipc/voice-plan-api';
import { isList } from '../../common/unknown-values';
import { ANSWER_MS, type Confirmations } from '../manage/confirmations';
import { VOICE_ID, VOICE_NAME } from '../voice/voice-id';
import { stopHere } from './problem';

export interface ConsentDeps {
  confirmations: () => Pick<Confirmations, 'request'>;
  getSetting: (key: string) => unknown;
  setSetting: (key: string, value: string[]) => unknown;
}

/** The CLIs that got a yes. A setting of its own: no patch of the settings, a phone's or a session's, gives one. */
export const CONSENT_KEY = 'voiceThinkersAllowed';

export class Consent {
  readonly #deps: ConsentDeps;

  constructor(deps: ConsentDeps) {
    this.#deps = deps;
  }

  isLetOut({ provider }: Pick<VoiceThinker, 'provider'>): boolean {
    return this.#allowed().includes(provider);
  }

  /** False for a no, or for no answer. */
  async mayGoOut({ provider, label, model }: VoiceThinker, signal: AbortSignal): Promise<boolean> {
    if (this.isLetOut({ provider })) return true;
    const where = model ? `${label} (${model})` : label;
    const asked = this.#deps.confirmations().request({
      sessionId: VOICE_ID, from: VOICE_NAME, client: VOICE_NAME, tool: 'think_outside', title: `Let ${label} think about your tasks?`, answers: 'voice-or-click', where: 'computer',
      details: [
        { label: 'What leaves this computer', value: 'The task in your words and the names of your projects; when you ask for a change or an explanation, the plan too. No file and no recording.' },
        { label: 'Where it goes', value: `To the model of ${where}, with your own login. It gets no tool: it can only answer.` },
        { label: 'After a yes', value: `It is not asked again for ${label}. The board always shows what was sent.` },
      ],
    }, { timeoutMs: ANSWER_MS, signal });
    if (!asked) return stopHere('Another question of the voice waits for you: answer that one first.');
    if (await asked.answer !== 'yes') return false;
    this.#deps.setSetting(CONSENT_KEY, [...new Set([...this.#allowed(), provider])]);
    return true;
  }

  #allowed(): string[] {
    const saved = this.#deps.getSetting(CONSENT_KEY);
    return isList(saved) ? saved.filter(each => typeof each === 'string') : [];
  }
}
