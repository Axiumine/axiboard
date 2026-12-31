// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Check that the test failed before: the command the project declares, shown as it runs, the user's yes to it, and what
// came of it.
import { useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import type { RedProofPlan, RedProofResult } from '../../../common/ipc/agents-checks-api';
import { textIn } from '../../../common/unknown-values';

const OUTCOMES: Readonly<Record<RedProofResult['outcome'], string>> = {
  'failed-before': 'Failed before: the test proves something.',
  'passed-before': 'Passed before: the test proves nothing.',
  'cannot-check': 'Cannot check.',
};

type Step = { at: 'idle' } | { at: 'reading' } | { at: 'ask'; plan: RedProofPlan } | { at: 'running' } | { at: 'done'; result: RedProofResult };

function useRedProof(sessionId: string, repository: string) {
  const [step, setStep] = useState<Step>({ at: 'idle' });
  const [error, setError] = useState('');
  const isRunning = useRef(false);
  // Closing the dialog stops the run.
  useEffect(
    () => () => {
      if (isRunning.current) void window.api.cancelRedProof();
    },
    [],
  );
  async function call<T extends object>(run: () => Promise<T | { error: string }>, then: (answer: T) => Step): Promise<void> {
    setError('');
    try {
      const answer = await run();
      if (!('error' in answer)) {
        setStep(then(answer));
        return;
      }
      setError(answer.error);
    } catch (failure) {
      setError(textIn(failure));
    }
    setStep({ at: 'idle' });
  }
  const prepare = (): void => {
    setStep({ at: 'reading' });
    void call(
      () => window.api.prepareRedProof(sessionId, repository),
      (plan: RedProofPlan) => ({ at: 'ask', plan }),
    );
  };
  const run = async (command: string): Promise<void> => {
    setStep({ at: 'running' });
    isRunning.current = true;
    await call(
      () => window.api.runRedProof(sessionId, command, repository),
      (result: RedProofResult) => ({ at: 'done', result }),
    );
    isRunning.current = false;
  };
  return { step, error, prepare, run };
}

function Ask({ plan, onRun }: Readonly<{ plan: RedProofPlan; onRun: (command: string) => void }>): ReactElement {
  const [command, setCommand] = useState(plan.commands[0] ?? '');
  return (
    <>
      <div className="agp-dim">The tests run in a temporary worktree, first with the code of this branch and then with the code of {plan.base}. It borrows the installed packages of your folder. This command runs on your computer, twice:</div>
      {plan.commands.length > 1 ? (
        <select className="settings-select" aria-label="Command" value={command} onChange={(event) => setCommand(event.target.value)}>
          {plan.commands.map((one) => (
            <option key={one} value={one}>
              {one}
            </option>
          ))}
        </select>
      ) : null}
      <pre className="agp-check-output">{command}</pre>
      <button type="button" className="ws-btn ws-btn--sm" onClick={() => onRun(command)}>
        Run this command
      </button>
    </>
  );
}

export function RedProof({ sessionId, repository }: Readonly<{ sessionId: string; repository: string }>): ReactElement {
  const { step, error, prepare, run } = useRedProof(sessionId, repository);
  return (
    <div className="agp-check-proof">
      {step.at === 'idle' || step.at === 'done' ? (
        <button type="button" className="ws-btn ws-btn--sm" onClick={prepare}>
          Check that the test failed before
        </button>
      ) : null}
      {step.at === 'reading' ? <div className="agp-dim">Reading the branch…</div> : null}
      {step.at === 'ask' ? <Ask plan={step.plan} onRun={(command) => void run(command)} /> : null}
      {step.at === 'running' ? (
        <>
          <div className="agp-dim" role="status">
            Running the tests…
          </div>
          <button type="button" className="ws-btn ws-btn--sm" onClick={() => void window.api.cancelRedProof()}>
            Stop
          </button>
        </>
      ) : null}
      {step.at === 'done' ? (
        <div role="status">
          <b className={`agp-check-${step.result.outcome}`}>{OUTCOMES[step.result.outcome]}</b>
          <div className="agp-dim">{step.result.reason}</div>
          {step.result.output ? <pre className="agp-check-output">{step.result.output}</pre> : null}
        </div>
      ) : null}
      {error ? (
        <div className="session-config-error" role="alert">
          {error}
        </div>
      ) : null}
    </div>
  );
}
