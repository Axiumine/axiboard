// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Improve in the message box: the session's CLI rewrites what is written there, as the desktop's button beside its Chat
// box has it done, and the rewrite takes its place until it is taken back. The run itself is the prompt improver's.
import { canImprove, canUndo, engineOf, type ImproveStep } from '@axiboard/shared/prompt-improver-button';
import { cliLabel, type PromptImproverSettings } from '@axiboard/shared/prompt-improver-model';
import { useRef, useState } from 'react';
import type { KeyBinding } from '../../ui/contract';
import { useLoaded, useShell } from '../../ui/hooks';
import { useRun } from '../knowledge/use-actions';
import { cancelImprovement, readImprover } from '../prompt-improver/data';
import { improve } from '../prompt-improver/improve';

export interface Improving {
  readonly sessionId: string;
  readonly session: { readonly type?: string | null; readonly runtime?: string | null };
  readonly text: string;
  readonly write: (text: string) => void;
  /** The box has the keyboard: the settings are read then. */
  readonly writing: boolean;
}

function saidOf(step: ImproveStep, text: string, engine: () => string): string | null {
  if (step.phase === 'running') return `Improving with ${engine()}…`;
  return canUndo(step, text) ? 'Rewritten. ctrl+z puts your text back.' : null;
}

/** The keys of Improve as things are, and what is said of a run. */
export function useImprove({ sessionId, session, text, write, writing }: Improving): { readonly keys: KeyBinding[]; readonly said: string | null } {
  const { link, dialogs } = useShell();
  const info = useLoaded(`chat-improver:${writing}`, (engine) => (writing && engine.has('improve-prompt') ? readImprover(engine) : Promise.resolve(null)), ['prompt-improver-settings-changed']);
  const [step, setStep] = useState<ImproveStep>({ phase: 'idle' });
  const latest = useRef(text);
  latest.current = text;
  const run = useRun();
  const start = (settings: PromptImproverSettings): void => run(() => improve({ link, dialogs, sessionId, runtime: session.runtime, settings, now: () => latest.current, step: setStep, replace: write }));
  const settings = info.data?.settings;
  const keys: KeyBinding[] = [];
  if (step.phase === 'running') keys.push({ key: 'ctrl+x', label: 'stop improving', run: () => run(() => cancelImprovement(link, sessionId)) });
  else if (settings && canImprove(session, settings) && text.trim()) keys.push({ key: 'ctrl+r', label: 'improve', run: () => start(settings) });
  if (canUndo(step, text)) {
    const { original } = step;
    keys.push({
      key: 'ctrl+z',
      label: 'undo',
      run: () => {
        write(original);
        setStep({ phase: 'idle' });
      },
    });
  }
  return { keys, said: saidOf(step, text, () => cliLabel(engineOf(settings, session.runtime))) };
}
