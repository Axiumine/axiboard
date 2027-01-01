// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The state of the "improve a prompt" view and its keys: the text, the step of the run, and writing it into the session.
import { useRef, useState } from 'react';
import { canUndo } from '@axiboard/shared/prompt-improver-button';
import type { ImproveStep } from '@axiboard/shared/prompt-improver-button';
import type { PromptImproverSettings } from '@axiboard/shared/prompt-improver-model';
import { insertText } from '../../ui/session-input';
import type { KeyBinding } from '../../ui/contract';
import { useKeys, useShell } from '../../ui/hooks';
import { useRun } from '../knowledge/use-actions';
import { cancelImprovement } from './data';
import { improve } from './improve';

export interface RunViewState {
  readonly text: string;
  /** Raised when the text is replaced from outside the field. */
  readonly version: number;
  readonly step: ImproveStep;
  readonly writing: boolean;
  readonly write: (text: string) => void;
}

interface Asked {
  readonly sessionId: string;
  readonly runtime: string | null | undefined;
  readonly settings: PromptImproverSettings;
  readonly focused: boolean;
}

function useText() {
  const [text, setText] = useState('');
  const [version, setVersion] = useState(0);
  const latest = useRef('');
  const write = (next: string): void => {
    latest.current = next;
    setText(next);
  };
  const replace = (next: string): void => {
    write(next);
    setVersion((was) => was + 1);
  };
  return { text, version, write, replace, now: (): string => latest.current };
}

export function useRunView({ sessionId, runtime, settings, focused }: Asked): RunViewState {
  const { link, dialogs } = useShell();
  const field = useText();
  const [step, setStep] = useState<ImproveStep>({ phase: 'idle' });
  const [writing, setWriting] = useState(true);
  const run = useRun();
  const start = (): void => run(() => improve({ link, dialogs, sessionId, runtime, settings, now: field.now, step: setStep, replace: field.replace }));
  // A session that asks something holds the text: it stays in the field.
  const send = (): void =>
    run(async () => {
      if (await insertText({ link, dialogs }, { current: sessionId }, field.now())) dialogs.notice('Written into the session. Nothing is sent.');
    });
  const stop = (): void => run(() => cancelImprovement(link, sessionId));
  // A key is bound only while it does something: unbound, the text field keeps it (ctrl+z undoes the typing).
  const keys: KeyBinding[] = [step.phase === 'running' ? { key: 'ctrl+x', label: 'stop', run: stop } : { key: 'ctrl+r', label: 'improve', run: start }];
  if (canUndo(step, field.text)) {
    const { original } = step;
    keys.push({
      key: 'ctrl+z',
      label: 'undo',
      run: () => {
        field.replace(original);
        setStep({ phase: 'idle' });
      },
    });
  }
  if (field.text.trim()) keys.push({ key: 'ctrl+s', label: 'put into the session', run: send });
  keys.push(writing ? { key: 'escape', label: 'leave', run: () => setWriting(false) } : { key: 'return', label: 'write', run: () => setWriting(true) });
  useKeys(focused, keys);
  return { text: field.text, version: field.version, step, writing, write: field.write };
}
