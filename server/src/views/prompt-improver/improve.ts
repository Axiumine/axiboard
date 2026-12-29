// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One run of the prompt improver: the question first when the settings ask for it, the run, and the rewrite in the
// place of the text, asked again when the text changed meanwhile.
import { changedMeanwhile, confirmText } from '@axiboard/shared/prompt-improver-button';
import type { ImproveStep } from '@axiboard/shared/prompt-improver-button';
import type { PromptImproverSettings } from '@axiboard/shared/prompt-improver-model';
import type { Dialogs } from '../../ui/contract';
import { messageOf } from '../../ui/hooks';
import type { Link } from '../../link/link';
import { improvePrompt } from './data';

export interface Run {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly sessionId: string;
  readonly runtime: string | null | undefined;
  readonly settings: PromptImproverSettings;
  /** The text as it is now. */
  readonly now: () => string;
  readonly step: (step: ImproveStep) => void;
  /** Puts another text in the field. */
  readonly replace: (text: string) => void;
}

async function agreed({ dialogs, settings, runtime }: Run): Promise<boolean> {
  if (!settings.confirm) return true;
  const { title, message } = confirmText(settings, runtime);
  return dialogs.confirm({ title, text: message, yes: 'Improve' });
}

/** The rewrite in the place of the text, unless the user keeps what they wrote meanwhile. */
async function offer(run: Run, sent: string, improved: string): Promise<void> {
  const changed = changedMeanwhile(sent, run.now());
  if (changed && !(await run.dialogs.confirm({ title: 'Replace your text?', text: 'It changed while it was being improved.', yes: 'Replace' }))) {
    run.step({ phase: 'idle' });
    return;
  }
  run.replace(improved);
  run.step({ phase: 'done', original: sent, improved });
}

export async function improve(run: Run): Promise<void> {
  const sent = run.now();
  if (!(await agreed(run))) return;
  run.step({ phase: 'running', sent });
  const runtime = run.runtime ? { runtime: run.runtime } : {};
  const result = await improvePrompt(run.link, { sessionId: run.sessionId, text: sent, ...runtime }).catch((error: unknown) => ({ ok: false as const, error: messageOf(error) }));
  if (result.ok && result.text) return offer(run, sent, result.text);
  run.step({ phase: 'idle' });
  if (!('cancelled' in result && result.cancelled)) run.dialogs.notice(result.error ?? 'The prompt could not be improved', 'error');
}
