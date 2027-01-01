// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The command of the red proof, whole, before the yes. It starts on No, and runs only once its end was on screen.
import { redProofIntro } from '@axiboard/shared/agents-quality-checks';
import type { RedProofPlan } from '@axiboard/shared/remote/dto-agents-checks';
import type { ReactNode } from 'react';
import { useHoldsEscape, useKeys } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { Preview } from '../away/preview';
import { PROOF_TITLE } from './red-proof';

interface AskedProps {
  readonly plan: RedProofPlan;
  readonly command: string;
  readonly focused: boolean;
  readonly run: (command: string) => void;
  readonly other: (plan: RedProofPlan, command: string) => void;
  readonly back: () => void;
}

export function ProofPreview({ plan, command, focused, run, other, back }: Readonly<AskedProps>): ReactNode {
  // Escape goes back to the report, not out of it.
  useHoldsEscape(true);
  useKeys(focused, plan.commands.length > 1 ? [{ key: 'o', label: 'other command', run: () => other(plan, command) }] : []);
  // Another command starts on No again, from its top.
  return <Preview key={command} title={PROOF_TITLE} text={`${plainText(redProofIntro(plan.base))}\n\n${command}`} yes="Run this command" focused={focused} onYes={() => run(command)} onNo={back} />;
}
