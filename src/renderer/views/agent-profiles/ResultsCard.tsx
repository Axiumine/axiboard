// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What each version of the instructions did, from what the app already keeps of its sessions.
import type { ReactElement } from 'react';
import type { VersionResults } from '../../../../shared/src/agent-trials';
import { useResults } from './trials-reads';

function costText({ cost, unpriced }: VersionResults): string {
  if (cost === null) return 'not known';
  return `${unpriced ? 'at least ' : ''}$${cost.toFixed(2)}`;
}

export function ResultsCard({ agentId }: Readonly<{ agentId: string }>): ReactElement | null {
  const { data, isRead } = useResults(agentId);
  if (!isRead || !data.length) return null;
  return (
    <div className="ws-card agp-results">
      <div className="ws-card-h">
        <span className="ws-card-title">Results</span>
        <span className="ws-card-meta">by version of the instructions</span>
      </div>
      <table className="agp-results-table">
        <thead>
          <tr>
            {['Version', 'Sessions', 'Files written', 'PRs merged', 'PRs closed', 'Cost'].map((head) => (
              <th key={head} scope="col">
                {head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((row) => (
            <tr key={row.revision}>
              <th scope="row">{row.revision}</th>
              <td>{row.sessions}</td>
              <td>{row.files}</td>
              <td>{row.merged}</td>
              <td>{row.closed}</td>
              <td>{costText(row)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="ws-card-text agp-dim">These are counts, not a mark: a version may have had harder work. Files that a command wrote are not seen.</div>
    </div>
  );
}
