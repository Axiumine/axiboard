// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What ran each stage of a job: the provider, the model and what the run cost.
import type { ReactElement } from 'react';
import type { FactoryJob, StageProvider } from '../../../common/factory/types';
import { PROVIDER_LABELS } from './labels';
import { formatCost } from './model';

/** One run of a stage, as the engine records it on the job (another part of the factory adds `runs` to FactoryJob). */
export interface JobRun {
  stage: string;
  provider: StageProvider;
  model: string;
  costUsd: number;
  /** The cost is worked out from the tokens and a price list, not billed. */
  costEstimated?: boolean;
  at: string;
}

/** The runs a job holds, none for a job that has not got the field yet. */
export function runsOf(job: FactoryJob): readonly JobRun[] {
  return (job as FactoryJob & { runs?: readonly JobRun[] }).runs ?? [];
}

/** A run's cost: '$0.42', and 'estimate' beside it when it was worked out and not billed. */
export function runCostText(run: Pick<JobRun, 'costUsd' | 'costEstimated'>): string {
  return run.costEstimated === true ? `${formatCost(run.costUsd)} (estimate)` : formatCost(run.costUsd);
}

export function JobRuns({ job }: Readonly<{ job: FactoryJob }>): ReactElement | null {
  const runs = runsOf(job);
  if (runs.length === 0) return null;
  return (
    <section className="fx-runs" aria-label="Runs">
      <table className="fx-runs-table">
        <thead>
          <tr><th>Stage</th><th>Provider</th><th>Model</th><th>Cost</th></tr>
        </thead>
        <tbody>
          {runs.map(run => (
            <tr key={`${run.at}:${run.stage}`} title={run.at}>
              <td>{run.stage}</td>
              <td>{PROVIDER_LABELS[run.provider]}</td>
              <td className="fx-fact-path">{run.model}</td>
              <td className="fx-num">{runCostText(run)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
