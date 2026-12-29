// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// prompt-improver-button.ts — the prompt improver on the phone and in the terminal: what the "✦" button does with the
// text being written. The computer runs the CLI (prompt-improver.ts); here only the steps of the button and what they say.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { cliLabel, CLIS } from './prompt-improver-model';
import type { ImproverCli, PromptImproverSettings } from './prompt-improver-model';

/** The button's step: nothing, a run for `sent`, or a rewrite that Undo can take back. */
type ImproveStep = { phase: 'idle' } | { phase: 'running'; sent: string } | { phase: 'done'; original: string; improved: string };

const isCli = (value: string): value is ImproverCli => CLIS.some((cli) => cli === value);

/** Does a session have a prompt the improver can take: a CLI session, the improver on. */
function canImprove(session: { type?: string | null; runtime?: string | null } | null | undefined, settings: PromptImproverSettings | null | undefined): boolean {
  if (!session || session.type === 'terminal' || !settings || !settings.enabled) return false;
  return isCli(session.runtime || 'claude');
}

/** Undo is offered while the field still holds the rewrite, untouched. */
function canUndo(step: ImproveStep, text: string): step is Extract<ImproveStep, { phase: 'done' }> {
  return step.phase === 'done' && text === step.improved;
}

/** The text was changed while it was being improved: ask before putting the rewrite in its place. */
function changedMeanwhile(sent: string, now: string): boolean {
  return sent !== now;
}

/** How long the phone waits: the computer's own limit, and a margin for the way back. */
function improveTimeoutMs(settings: Pick<PromptImproverSettings, 'timeoutSec'> | null | undefined): number {
  const sec = settings && Number.isInteger(settings.timeoutSec) ? settings.timeoutSec : 120;
  return (sec + 20) * 1000;
}

/** The engine for a session, as the computer will choose it. */
function engineOf(settings: Pick<PromptImproverSettings, 'engine'> | null | undefined, runtime?: string | null): ImproverCli {
  const engine = settings?.engine;
  if (engine && engine !== 'session' && isCli(engine)) return engine;
  return runtime && isCli(runtime) ? runtime : 'claude';
}

/** The question before a run (settings.confirm). */
function confirmText(settings: PromptImproverSettings, runtime?: string | null): { title: string; message: string } {
  const engine = cliLabel(engineOf(settings, runtime));
  const context = settings.context === 'recent' ? 'with the last turns of the conversation' : 'with the prompt only';
  return {
    title: 'Improve this prompt?',
    message: `${engine} on the computer rewrites it ${context}, using your subscription. The rewrite takes the place of your text; nothing is sent.`,
  };
}

export { canImprove, canUndo, changedMeanwhile, improveTimeoutMs, engineOf, confirmText };
export type { ImproveStep };
