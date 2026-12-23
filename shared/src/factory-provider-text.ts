// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the user agrees to when a project's code may go to Codex or through OpenCode, and what each provider is on this computer.
import type { FactorySettings, ProviderStatus, QuotaView } from './factory-types';

type ConsentProvider = 'codex' | 'opencode';

interface ProviderConsentText {
  title: string;
  intro: string;
  points: readonly string[];
  /** The button that asks for the consent, and the one that takes it back. */
  allow: string;
  revoke: string;
  /** What taking it back does, asked before it does it. */
  revokeQuestion: string;
}

const BACK_TO_CLAUDE = 'Its stages go back to Claude Code.';

const PROVIDER_CONSENT: Readonly<Record<ConsentProvider, ProviderConsentText>> = {
  codex: {
    title: 'Send code to Codex',
    intro: "Stages you set to Codex run in the job's worktree through the Codex CLI on this computer. What they read goes to OpenAI.",
    points: [
      'Where the code goes: to OpenAI, with your own Codex login. Axiboard sends it nowhere else.',
      'Which stages: only the ones you set to Codex in the settings. Every other stage stays on Claude Code.',
      'What it costs: on a ChatGPT plan it uses the plan; with an API key it is billed per token, and its quota is not measured.',
      `You can take this back at any time. ${BACK_TO_CLAUDE}`,
    ],
    allow: 'Allow Codex...',
    revoke: 'Revoke Codex',
    revokeQuestion: `Stop sending this project's code to Codex? ${BACK_TO_CLAUDE}`,
  },
  opencode: {
    title: 'Send code through OpenCode',
    intro: "Stages you set to OpenCode run through the OpenCode CLI on this computer, on the model you choose. What they read goes to that model's provider.",
    points: [
      'Where the code goes: to the provider of each model you choose (for an OpenRouter model, OpenRouter and the company that serves it), under that provider\'s terms.',
      "Free models: the provider's data policy is not guaranteed, they may keep what you send, and OpenRouter allows about 50 free requests a day.",
      'Which stages: only the ones you set to OpenCode in the settings. Every other stage stays on Claude Code.',
      'The builder, if you set it to OpenCode, edits, runs commands and commits without a system sandbox: its shell can read and write outside the worktree.',
      `You can take this back at any time. ${BACK_TO_CLAUDE}`,
    ],
    allow: 'Allow OpenCode...',
    revoke: 'Revoke OpenCode',
    revokeQuestion: `Stop sending this project's code through OpenCode? ${BACK_TO_CLAUDE}`,
  },
};

/** What Codex is on this computer: its version and login, or why it cannot run stages here. */
function codexLine(status: ProviderStatus | undefined): string {
  if (status === undefined) return 'Not read from this computer yet.';
  const { codex } = status;
  if (!codex.available) return 'Not installed on this computer.';
  const version = codex.version === null ? 'Codex' : `Codex ${codex.version}`;
  if (!codex.supported) return `${version}: ${codex.why ?? 'it cannot run stages here.'}`;
  if (codex.auth === 'chatgpt') return `${version}, logged in with a ChatGPT plan.`;
  if (codex.auth === 'apikey') return `${version}, logged in with an API key: billed per token, quota not measured.`;
  return `${version}, not logged in.`;
}

/** What the switch that offers OpenCode says: off by default, and what turning it off does. */
const OFFER_OPENCODE = {
  label: 'Offer OpenCode (experimental)',
  hint: 'Off by default. While it is off in every project the app does not run OpenCode, does not ask OpenRouter for anything and shows nothing else of it. Turning it off takes back the consent below, and the stages that ran on OpenCode go back to Claude Code.',
  offQuestion: `Stop offering OpenCode in this project? ${BACK_TO_CLAUDE}`,
} as const;

/** What OpenCode is on this computer. */
function opencodeLine(status: ProviderStatus | undefined): string {
  if (status === undefined) return 'Not read from this computer yet.';
  if (!status.opencode.available) return 'Not installed on this computer.';
  return status.opencode.version === null ? 'OpenCode is installed.' : `OpenCode ${status.opencode.version}`;
}

const percentOf = (value: number | null): string => (value === null ? '?' : `${Math.round(value)}%`);

/** What the quota of a provider says now, or null when there is nothing to say (it reads none, or the account has no window). */
function providerQuotaLine(view: QuotaView | undefined): string | null {
  if (view === undefined) return null;
  if (view.pausedBy !== null) return view.resetsAt === null ? 'Paused: quota used up.' : `Paused: quota used up until ${new Date(view.resetsAt).toLocaleString()}.`;
  if (view.sessionPercent === null && view.weekPercent === null) return null;
  return `Quota 5h ${percentOf(view.sessionPercent)} · week ${percentOf(view.weekPercent)}`;
}

/** The title of the providers section and what each provider's line is for. */
const PROVIDER_FIELDS = {
  title: 'Providers',
  codex: { label: 'Codex', hint: 'Runs stages through the Codex CLI. What it reads goes to OpenAI.' },
  opencode: { label: 'OpenCode', hint: 'Runs stages on the models of OpenRouter and other providers. What it reads goes to the provider of the model.' },
  offer: 'Experimental',
} as const;

/** The words of the OpenRouter key field. */
const KEY_TEXT = {
  label: 'OpenRouter key',
  hint: "Lets OpenCode reach OpenRouter's models. It is kept encrypted by the app, for every project, and is never shown again.",
  placeholderSaved: 'Replace the saved key',
  placeholderNew: 'sk-or-...',
  save: 'Save key',
  saving: 'Saving...',
  forget: 'Forget key',
  waiting: 'The computer may ask for your permission in a window of its own. Allow it there to finish saving the key.',
} as const;

/** The placeholder of the key field: it holds a saved key or not. */
const keyPlaceholder = (saved: boolean): string => (saved ? KEY_TEXT.placeholderSaved : KEY_TEXT.placeholderNew);

/** What the key line says: that it is saved, and, until the form saves again, that the computer could not read the one that was. */
const savedText = (done: boolean | null, unreadable: boolean): string => (done === null && unreadable ? 'Saved, but this computer cannot read it: save it again' : 'Saved');

/** Whether the provider can be allowed at all: it is on this computer and can run stages. */
function canAllow(provider: ConsentProvider, status: ProviderStatus | undefined): boolean {
  if (status === undefined) return false;
  return provider === 'codex' ? status.codex.supported : status.opencode.available;
}

/** Whether the project's settings put a stage on OpenCode or hold its consent: turning the offer off then changes something. */
function usesOpenCode({ providers, providerConsents }: Pick<FactorySettings, 'providers' | 'providerConsents'>): boolean {
  return providerConsents?.opencode !== undefined || Object.values(providers ?? {}).includes('opencode');
}

export { KEY_TEXT, OFFER_OPENCODE, PROVIDER_CONSENT, PROVIDER_FIELDS, canAllow, codexLine, keyPlaceholder, opencodeLine, providerQuotaLine, savedText, usesOpenCode };
export type { ConsentProvider, ProviderConsentText };
