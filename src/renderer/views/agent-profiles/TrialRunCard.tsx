// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Run: the two versions of the instructions on every case, said what it costs before it starts, and the result with
// its yes and its no.
import type { ReactElement } from 'react';
import { passedOf, trialScore, type TrialOverview, type TrialPlan, type TrialResult, type TrialRun } from '../../../../shared/src/agent-trials';
import type { AgentProfile } from '../../../../shared/src/agent-profile';
import { confirmOnTarget } from '../../ui/overlay-target';
import { changing } from './agent-changes';
import { CLI_NAMES } from './agent-look';

/** The words of the question before a run. */
export function planText(agent: AgentProfile, plan: TrialPlan): string {
  const judges = plan.judges.map((cli) => CLI_NAMES[cli]).join(' and ');
  const questions = plan.questions ? ` and ${plan.questions} questions with no tool (to ${judges})` : '';
  const commands = plan.commands.length ? `\n\nAxiboard will run, in a copy of the repository:\n${plan.commands.join('\n')}` : '';
  return `Run the trials?\n\n${plan.sessions} coding sessions${questions} on ${CLI_NAMES[agent.cli]} (${plan.model || 'default model'}), one after the other: ${plan.labels[0]} and ${plan.labels[1]}. They use your quota. The sessions edit files and run no command of their own.${commands}`;
}

async function run(agent: AgentProfile, reload: () => void): Promise<void> {
  const plan = await changing(() => window.api.planAgentTrials(agent.id));
  if (!plan || !confirmOnTarget(planText(agent, plan))) return;
  await changing(() => window.api.startAgentTrials(agent.id));
  reload();
}

function CaseResult({ results }: Readonly<{ results: readonly TrialResult[] }>): ReactElement {
  return (
    <details className="agp-trial-result">
      <summary>
        <span className="ws-card-strong">{results[0]?.caseName}</span>
        {results.map((result) => (
          <span key={result.version} className={`ws-chip ws-chip--status${result.pass ? ' active' : ' snoozed'}`}>
            {result.version}: {result.pass ? 'passed' : 'failed'}
          </span>
        ))}
      </summary>
      {results.flatMap((result) =>
        result.checks.map((check) => (
          <div key={`${result.version}:${check.text}`} className="agp-check-result">
            <span>
              {result.version} · {check.pass ? 'passed' : 'failed'} · {check.text}
            </span>
            <pre className="agp-check-detail">{check.detail}</pre>
          </div>
        )),
      )}
    </details>
  );
}

function Decision({ agentId, last, reload }: Readonly<{ agentId: string; last: TrialRun; reload: () => void }>): ReactElement | null {
  if (last.decided) return <div className="ws-card-text agp-dim">{last.decided === 'adopted' ? 'Adopted.' : 'Discarded.'}</div>;
  if (last.state !== 'done') return null;
  const decide = (adopt: boolean): void => {
    void changing(() => window.api.decideAgentTrials(agentId, adopt)).then(reload);
  };
  return (
    <div className="ws-card-row agp-buttons">
      <button type="button" className="ws-btn ws-btn--sm ws-btn--primary agp-accept" onClick={() => decide(true)}>
        Adopt {last.labels[1]}
      </button>
      <button type="button" className="ws-btn ws-btn--sm agp-discard" onClick={() => decide(false)}>
        Discard it, keep {last.labels[0]}
      </button>
    </div>
  );
}

const ENDED = { running: 'Running', done: 'Done', cancelled: 'Stopped', failed: 'Did not finish' } as const;

function LastRun({ agentId, last, reload }: Readonly<{ agentId: string; last: TrialRun; reload: () => void }>): ReactElement {
  const cases = [...new Set(last.results.map((result) => result.caseId))];
  return (
    <>
      <div className="ws-card-text" role="status">
        {ENDED[last.state]}
        {last.state === 'running' ? ` · ${last.done} of ${last.total} sessions` : ''}
        {last.state === 'done' ? (
          <>
            {' '}
            · <b>{trialScore(last)}</b> ({last.labels[0]} passed {passedOf(last.results, 'before')}, {last.labels[1]} passed {passedOf(last.results, 'after')})
          </>
        ) : null}
        {last.error ? <div className="agp-warning">{last.error}</div> : null}
      </div>
      {cases.map((id) => (
        <CaseResult key={id} results={last.results.filter((result) => result.caseId === id)} />
      ))}
      <Decision agentId={agentId} last={last} reload={reload} />
    </>
  );
}

export function TrialRunCard({ agent, trials, reload }: Readonly<{ agent: AgentProfile; trials: TrialOverview; reload: () => void }>): ReactElement {
  const { run: last, busyWith, cases } = trials;
  return (
    <div className="ws-card">
      <div className="ws-card-h">
        <span className="ws-card-title">Compare two versions</span>
        <span className="ws-card-meta">{trials.proposal ? 'today’s instructions and the proposal' : 'today’s instructions and the ones before'}</span>
      </div>
      <div className="ws-card-row agp-buttons">
        {busyWith === agent.id ? (
          <button type="button" className="ws-btn ws-btn--sm agp-stop" onClick={() => void changing(() => window.api.stopAgentTrials()).then(reload)}>
            Stop
          </button>
        ) : (
          <button type="button" className="ws-btn ws-btn--sm ws-btn--primary agp-run" disabled={!!busyWith || !cases.length} title={busyWith ? 'Another agent’s trials are running.' : undefined} onClick={() => void run(agent, reload)}>
            Run…
          </button>
        )}
      </div>
      {last ? <LastRun agentId={agent.id} last={last} reload={reload} /> : null}
    </div>
  );
}
