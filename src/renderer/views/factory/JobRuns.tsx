// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What ran each stage of a job: the provider, the model and what the run cost.
import type { ReactElement } from 'react';
import type { FactoryJob, StageRunRecord } from '../../../common/factory/types';
import { PROVIDER_LABELS } from '../../../../shared/src/factory-labels';
import { runCostText } from '../../../../shared/src/factory-board-model';

/** The runs a job holds, none for a job that has not got the field yet. */
export function runsOf(job: FactoryJob): readonly StageRunRecord[] {
  return job.runs ?? [];
}

export function JobRuns({ job }: Readonly<{ job: FactoryJob }>): ReactElement | null {
  const runs = runsOf(job);
  if (runs.length === 0) return null;
  return (
    <section className="fx-runs" aria-label="Runs">
      <table className="fx-runs-table">
        <thead>
          <tr>
            <th>Stage</th>
            <th>Provider</th>
            <th>Model</th>
            <th>Cost</th>
          </tr>
        </thead>
        <tbody>
          {runs.map((run) => (
            <tr key={`${run.at}:${run.stage}`} title={run.at}>
              <td>{run.stage}</td>
              <td>{PROVIDER_LABELS[run.provider]}</td>
              <td className="fx-fact-path" title={run.model}>
                {run.model}
              </td>
              <td className="fx-num">{runCostText(run)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
