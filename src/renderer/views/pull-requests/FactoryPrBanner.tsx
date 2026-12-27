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
import { BANNER_LABELS, FINAL_STAGES, bannerText, canFeedback, jobOfPr } from '../../../../shared/src/factory-board-model';
import { COMPOSERS } from '../../../../shared/src/factory-job-actions';
import { wantJob } from '../factory/pending-job';
import { useTabState } from '../factory/tab-state';
import { showPageTab } from '../project-page/routing';

export interface FactoryPrBannerProps {
  readonly projectId: string;
  /** The repository folder of the pull request's list. */
  readonly repoPath: string;
  readonly pr: { readonly number: number; readonly url?: string };
}

type Mode = 'feedback' | 'reject';

function Banner({ projectId, job }: Readonly<{ projectId: string; job: FactoryJobView }>): ReactElement {
  const [mode, setMode] = useTabState<Mode | null>(projectId, `banner:${job.id}:mode`, null);
  const { busy, error, runJob } = useFactoryActions(projectId);
  const open = (): void => {
    wantJob(projectId, job.id);
    showPageTab({ id: projectId }, 'factory');
  };
  const send = async (text: string): Promise<void> => {
    if (mode !== null && (await runJob(job.id, mode === 'reject' ? { op: 'reject', reason: text } : { op: 'feedback', text }))) {
      forgetComposer(projectId, `banner:${job.id}:${mode}`);
      setMode(null);
    }
  };
  const button = (label: string, run: () => void): ReactElement => (
    <button type="button" className="ws-btn ws-btn--sm" disabled={busy} onClick={run}>
      {label}
    </button>
  );
  return (
    <div className="fx-pr-banner" role="note">
      <div className="fx-pr-banner-row">
        <span className="fx-pr-banner-text">{bannerText(job.item.title)}</span>
        {button(BANNER_LABELS.open, open)}
        {canFeedback(job) && button(BANNER_LABELS.feedback, () => setMode('feedback'))}
        {!FINAL_STAGES.includes(job.stage) && button(BANNER_LABELS.reject, () => setMode('reject'))}
      </div>
      {mode !== null && (
        <Composer
          key={mode}
          projectId={projectId}
          slot={`banner:${job.id}:${mode}`}
          label={COMPOSERS[mode].label}
          submitLabel={COMPOSERS[mode].submit}
          busy={busy}
          onSubmit={(text) => {
            void send(text);
          }}
          onCancel={() => setMode(null)}
        />
      )}
      {error && (
        <div className="fx-error" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}

export function FactoryPrBanner({ projectId, repoPath, pr }: Readonly<FactoryPrBannerProps>): ReactElement | null {
  const factory = useFactoryProject(projectId);
  const job = factory?.enabled ? jobOfPr(factory.jobs, { repoPath, pr }) : undefined;
  return job === undefined ? null : <Banner projectId={projectId} job={job} />;
}
