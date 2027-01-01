// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Check that the test failed before": the command the project declares, shown as it runs, the user's yes to it, and what
// came of it. The command is read in a scrolled preview (red-proof-preview.tsx): it names every changed test, and a
// dialog would cut a long one. Leaving the screen stops the run.
import type { RedProofPlan, RedProofResult } from '@axiboard/shared/remote/dto-agents-checks';
import { useEffect, useRef, useState } from 'react';
import { accepted, attempt } from '../../ui/attempt';
import { useShell } from '../../ui/hooks';
import { editableText } from '../../ui/plain-text';

export type Step = { readonly at: 'idle' } | { readonly at: 'reading' } | { readonly at: 'ask'; readonly plan: RedProofPlan; readonly command: string } | { readonly at: 'running' } | { readonly at: 'done'; readonly result: RedProofResult };

export const PROOF_TITLE = 'Check that the test failed before';

const IDLE: Step = { at: 'idle' };

const HIDDEN = 'This command holds characters that cannot be shown here: run the check from the desktop app.';

/** What cannot be shown whole is not run: the yes must be to what is read. */
function askedOf(plan: RedProofPlan): Step {
  const commands = plan.commands.filter((one) => editableText(one) === one);
  if (!commands.length) throw new Error(HIDDEN);
  return { at: 'ask', plan: { ...plan, commands }, command: String(commands[0]) };
}

export function useRedProof(sessionId: string, repository: string) {
  const { link, dialogs } = useShell();
  const [step, setStep] = useState<Step>(IDLE);
  const running = useRef(false);
  const show = (next: Step): void => {
    running.current = next.at === 'running';
    setStep(next);
  };
  const during = async (busy: Step, work: () => Promise<Step>): Promise<void> => {
    show(busy);
    let next = IDLE;
    await attempt(dialogs, async () => {
      next = await work();
    });
    show(next);
  };
  const read = (): Promise<void> => during({ at: 'reading' }, async () => askedOf(accepted(await link.request('prepare-red-proof', sessionId, repository))));
  const run = (command: string): Promise<void> => during({ at: 'running' }, async () => ({ at: 'done', result: accepted(await link.request('run-red-proof', sessionId, command, repository)) }));
  /** Where the project declares more than one: which one is read and run. */
  const other = async (plan: RedProofPlan, command: string): Promise<void> => {
    const picked = await dialogs.pick({ title: 'Command', choices: plan.commands.map((one) => ({ id: one, title: one })), initial: command });
    if (picked !== null) show({ at: 'ask', plan, command: picked });
  };
  const back = (): void => show(IDLE);
  const stop = (): void => void attempt(dialogs, () => link.request('cancel-red-proof'));
  useEffect(
    () => () => {
      if (running.current) link.request('cancel-red-proof').catch(() => undefined);
    },
    [link],
  );
  return { step, start: () => void read(), run: (command: string) => void run(command), other: (plan: RedProofPlan, command: string) => void other(plan, command), back, stop };
}
