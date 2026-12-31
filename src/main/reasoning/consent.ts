// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The user's yes before anything of theirs goes to a model that is not on this
// computer. It is asked once for each CLI, and what was answered with a yes is
// kept until the user takes it back; a no is for that time only. A yes is for
// the CLI, with any model and account of it, and the question says so. The
// voice asks it, and a session that asks an agent of another provider: each
// keeps its own yes, as what leaves the computer is not the same. To take a CLI
// back takes both.

import { isWorkCli, providerLabel } from '../../../shared/src/settings-work';
import type { Answers } from '../../common/ipc/confirmations-api';
import type { AllowedThinker, VoiceThinker } from '../../common/ipc/voice-plan-api';
import { isList } from '../../common/unknown-values';
import { ANSWER_MS, type Confirmations } from '../manage/confirmations';
import { VOICE_ID, VOICE_NAME } from '../voice/voice-id';
import { stopHere } from './problem';

export interface ConsentDeps {
  confirmations: () => Pick<Confirmations, 'request'>;
  /** How the conversation there is now lets the user say yes. */
  answers: () => Answers;
  getSetting: (key: string) => unknown;
  setSetting: (key: string, value: string[]) => unknown;
  /** Another CLI got the yes, or one no longer has it. */
  changed: (allowed: AllowedThinker[]) => void;
}

/** The CLIs that got a yes. A setting of its own: no patch of the settings, a phone's or a session's, gives one. */
export const CONSENT_KEY = 'voiceThinkersAllowed';
/** The same for the questions of sessions to agents. */
export const AGENT_CONSENT_KEY = 'agentThinkersAllowed';

/** What it can do there (cli-question.ts): Codex is closed in an empty folder, and the others have no tool at all. */
const limitsOf = (provider: string): string => (provider === 'codex' ? 'It works closed, without the network and without your files.' : 'It gets no tool: it can only answer.');

/** No option of Codex leaves out what the user wrote for all its sessions. */
const filesOf = (provider: string): string => (provider === 'codex' ? 'Your own instructions for Codex (its AGENTS.md) go too, as in every session of it. No other file and no recording.' : 'No file and no recording.');

/** Only Claude Code takes a picture (pictures.ts). */
const picturesOf = (provider: string): string => (provider === 'claude' ? ' A picture of a window goes only when you ask to be shown where a step is, or say yes to a step that uses the screen.' : '');

/** Codex and Claude Code have one company behind them; with OpenCode it is that of the model. */
const companyOf = (provider: string): string => (provider === 'opencode' ? ' The company that gets it is the one of the model, whichever you choose.' : '');

/** A session that asks an agent, and the agent's CLI. */
export interface AgentAsker {
  sessionId: string;
  /** The session's name. */
  from: string;
  agent: string;
  provider: VoiceThinker['provider'];
  label: string;
  model: string;
}

/** A call of a tool waits this long at most, and the answer of the agent has to fit in it too. */
const AGENT_ANSWER_MS = 300_000;

export class Consent {
  readonly #deps: ConsentDeps;

  constructor(deps: ConsentDeps) {
    this.#deps = deps;
  }

  /** The CLIs that have a yes of the user, of either kind. */
  allowed(): AllowedThinker[] {
    return [...new Set([...this.#allowed(CONSENT_KEY), ...this.#allowed(AGENT_CONSENT_KEY)])].filter(isWorkCli).map((provider) => ({ provider, label: providerLabel(provider) }));
  }

  takeBack(provider: string): void {
    for (const key of [CONSENT_KEY, AGENT_CONSENT_KEY])
      this.#deps.setSetting(
        key,
        this.#allowed(key).filter((each) => each !== provider),
      );
    this.#deps.changed(this.allowed());
  }

  /** Whether the voice has its yes for this CLI. */
  isLetOut({ provider }: Pick<VoiceThinker, 'provider'>): boolean {
    return this.#allowed(CONSENT_KEY).includes(provider);
  }

  /** The yes for a session that asks an agent of this CLI. False for a no, or for no answer. */
  async mayAskAgent({ sessionId, from, agent, provider, label, model }: AgentAsker, signal: AbortSignal): Promise<boolean> {
    if (this.#allowed(AGENT_CONSENT_KEY).includes(provider)) return true;
    const where = model ? `${label} (${model})` : label;
    const asked = this.#deps.confirmations().request(
      {
        sessionId,
        from,
        tool: 'ask_agent',
        title: `Let “${agent}” answer with ${label}?`,
        where: 'computer',
        details: [
          { label: 'What leaves this computer', value: `The question and the text this session passes, with the instructions and the memory of “${agent}”. Secrets of a known shape are masked. ${filesOf(provider)}` },
          { label: 'Where it goes', value: `To the model of ${where}, with your own login. ${limitsOf(provider)}${companyOf(provider)}` },
          { label: 'After a yes', value: 'Any model and any account of it may answer the questions your sessions ask your agents, until you take it back in Settings › CLIs & sessions.' },
        ],
      },
      { timeoutMs: AGENT_ANSWER_MS, signal },
    );
    if (!asked) return stopHere('A question of this session waits for the user already: it must be answered first.');
    if ((await asked.answer) !== 'yes') return false;
    this.#keep(AGENT_CONSENT_KEY, provider);
    return true;
  }

  /** The voice's yes. False for a no, or for no answer. */
  async mayGoOut({ provider, label, model }: VoiceThinker, signal: AbortSignal): Promise<boolean> {
    if (this.isLetOut({ provider })) return true;
    const where = model ? `${label} (${model})` : label;
    const asked = this.#deps.confirmations().request(
      {
        sessionId: VOICE_ID,
        from: VOICE_NAME,
        client: VOICE_NAME,
        tool: 'think_outside',
        title: `Let ${label} think about your tasks?`,
        answers: this.#deps.answers(),
        details: [
          { label: 'What leaves this computer', value: `The task in your words and the names of your projects; when you ask for a change or an explanation, the plan too. ${filesOf(provider)}${picturesOf(provider)}` },
          { label: 'Where it goes', value: `To the model of ${where}, with your own login. ${limitsOf(provider)}${companyOf(provider)}` },
          { label: 'After a yes', value: 'Any model and any account of it may, until you take it back in Settings › CLIs & sessions.' },
        ],
      },
      { timeoutMs: ANSWER_MS, signal },
    );
    if (!asked) return stopHere('Another question of the voice waits for you: answer that one first.');
    if ((await asked.answer) !== 'yes') return false;
    this.#keep(CONSENT_KEY, provider);
    return true;
  }

  #keep(key: string, provider: string): void {
    this.#deps.setSetting(key, [...new Set([...this.#allowed(key), provider])]);
    this.#deps.changed(this.allowed());
  }

  #allowed(key: string): string[] {
    const saved = this.#deps.getSetting(key);
    return isList(saved) ? saved.filter((each) => typeof each === 'string') : [];
  }
}
