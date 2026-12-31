// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Check that the test failed before: the command the project declares, shown as it runs, the user's yes to it, and what
// came of it.
import { useState } from 'react';
import { Text } from 'react-native';

import { FactoryButton } from '@/components/factory/FactoryButton';
import { ErrorText, SelectRow } from '@/components/form';
import { useCapability, useConnection } from '@/store/connection';
import { RED_PROOF_OUTCOMES, redProofIntro } from '@axiboard/shared/agents-quality-checks';
import type { RedProofPlan, RedProofResult } from '@axiboard/shared/remote/dto-agents-checks';
import { Card, styles } from './parts';
import { useRedProof } from './useRedProof';

function Ask({ plan, onRun }: { plan: RedProofPlan; onRun: (command: string) => void }) {
  const [command, setCommand] = useState(plan.commands[0] ?? '');
  const online = useConnection((s) => s.status.state === 'online');
  return (
    <>
      <Text style={styles.note}>{redProofIntro(plan.base)}</Text>
      {plan.commands.length > 1 ? <SelectRow title="Command" choices={plan.commands.map((one) => ({ key: one, label: one }))} selected={command} onSelect={setCommand} /> : null}
      <Text style={styles.mono} selectable>
        {command}
      </Text>
      <FactoryButton label="Run this command" disabled={!command || !online} onPress={() => onRun(command)} />
    </>
  );
}

function Done({ result }: { result: RedProofResult }) {
  return (
    <>
      <Text style={result.outcome === 'failed-before' ? styles.title : styles.warn}>{RED_PROOF_OUTCOMES[result.outcome]}</Text>
      <Text style={styles.note}>{result.reason}</Text>
      {result.output ? (
        <Text style={styles.mono} selectable>
          {result.output}
        </Text>
      ) : null}
    </>
  );
}

export function RedProof({ sessionId, repository }: { sessionId: string; repository: string }) {
  const { step, error, left, prepare, run, stop } = useRedProof(sessionId, repository);
  const can = useCapability('run-red-proof');
  if (!can && step.at === 'idle') return null;
  return (
    <Card>
      {step.at === 'idle' || step.at === 'done' ? <FactoryButton label="Check that the test failed before" onPress={() => void prepare()} /> : null}
      {step.at === 'reading' ? <Text style={styles.note}>Reading the branch…</Text> : null}
      {step.at === 'ask' ? <Ask plan={step.plan} onRun={(command) => void run(command)} /> : null}
      {step.at === 'running' ? (
        <>
          <Text style={styles.note} accessibilityLiveRegion="polite">
            Running the tests…
          </Text>
          <Text style={styles.note}>Leaving this page stops the run.</Text>
          <FactoryButton label="Stop" danger onPress={stop} />
        </>
      ) : null}
      {step.at === 'done' ? <Done result={step.result} /> : null}
      <ErrorText>{error}</ErrorText>
      {left && step.at !== 'running' ? <FactoryButton label="Stop the run on the computer" danger onPress={stop} /> : null}
    </Card>
  );
}
