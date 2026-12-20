// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A banner over an open pull request the factory made: who made it, a way into its job, and the two things the user
// does to a pull request that is ready (send feedback for another build, or reject it). Nothing is drawn for any
// other pull request.
import type { ReactElement } from 'react';
import type { FactoryJobView } from '../../../common/factory/types';
import { Composer, forgetComposer } from '../factory/Composer';
import { useFactoryActions } from '../factory/job-actions';
import { useFactoryProject } from '../factory/marks';
import { canFeedback } from '../../../../shared/src/factory-board-model';
import { wantJob } from '../factory/pending-job';
import { useTabState } from '../factory/tab-state';
import { showProjectTab } from '../project-page/routing';

export interface FactoryPrBannerProps {
  readonly projectId: string;
  /** The repository folder of the pull request's list. */
  readonly repoPath: string;
  readonly pr: { readonly number: number; readonly url?: string };
}

type Mode = 'feedback' | 'reject';

const FINAL = ['merged', 'rejected', 'stopped'];

/** The job whose pull request this is: the same number, in the same repository (its URL, or its folder). */
function jobOf(jobs: readonly FactoryJobView[], { repoPath, pr }: Pick<FactoryPrBannerProps, 'repoPath' | 'pr'>): FactoryJobView | undefined {
  return jobs.find(job => job.pr?.number === pr.number && (job.folder === repoPath || (pr.url !== undefined && job.pr.url === pr.url)));
}

function Banner({ projectId, job }: Readonly<{ projectId: string; job: FactoryJobView }>): ReactElement {
  const [mode, setMode] = useTabState<Mode | null>(projectId, `banner:${job.id}:mode`, null);
  const { busy, error, runJob } = useFactoryActions(projectId);
  const open = (): void => {
    wantJob(projectId, job.id);
    showProjectTab({ id: projectId } as never, 'factory');
  };
  const send = async (text: string): Promise<void> => {
    if (mode !== null && await runJob(job.id, mode === 'reject' ? { op: 'reject', reason: text } : { op: 'feedback', text })) {
      forgetComposer(projectId, `banner:${job.id}:${mode}`);
      setMode(null);
    }
  };
  const button = (label: string, run: () => void): ReactElement => <button type="button" className="ws-btn ws-btn--sm" disabled={busy} onClick={run}>{label}</button>;
  return (
    <div className="fx-pr-banner" role="note">
      <div className="fx-pr-banner-row">
        <span className="fx-pr-banner-text">{`Made by the factory for ${job.item.title}`}</span>
        {button('Open the job', open)}
        {canFeedback(job) && button('Send feedback', () => setMode('feedback'))}
        {!FINAL.includes(job.stage) && button('Reject', () => setMode('reject'))}
      </div>
      {mode !== null && (
        <Composer
          key={mode} projectId={projectId} slot={`banner:${job.id}:${mode}`} label={mode === 'reject' ? 'Why reject it?' : 'What should change?'} submitLabel={mode === 'reject' ? 'Reject' : 'Send feedback'}
          busy={busy} onSubmit={text => { void send(text); }} onCancel={() => setMode(null)}
        />
      )}
      {error && <div className="fx-error" role="alert">{error}</div>}
    </div>
  );
}

export function FactoryPrBanner({ projectId, repoPath, pr }: Readonly<FactoryPrBannerProps>): ReactElement | null {
  const factory = useFactoryProject(projectId);
  const job = factory?.enabled ? jobOf(factory.jobs, { repoPath, pr }) : undefined;
  return job === undefined ? null : <Banner projectId={projectId} job={job} />;
}
