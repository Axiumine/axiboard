// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A rejected commit: why, what failed, the check's output, and what can be done with it.
import type { ReactElement } from 'react';
import type { MergeQueueAction, QueueFailure, QueueItem } from '../../../common/ipc/merge-queue-api';
import { useTabState } from '../factory/tab-state';
import { errorMessage } from '../factory/use-request';
import { openStartedSession } from '../activity/openers';
import { SaveAsTrialButton } from '../agent-profiles/save-as-trial';
import { adviceText, fixText, rejectionText } from '../../../../shared/src/merge-queue-text';
import { SentBy } from './QueueRows';
import type { RowsProps } from './QueueRows';

function Log({ projectId, entryId, title }: Readonly<{ projectId: string; entryId: string; title: string }>): ReactElement {
  // Kept outside the root: the page draws the tab again often, and an open log stays open.
  const [log, setLog] = useTabState<{ text: string; failed: boolean } | null>(projectId, `mq-log:${entryId}`, null);
  const toggle = async (): Promise<void> => {
    if (log) {
      setLog(null);
      return;
    }
    try {
      const answer = await window.api.readMergeQueueLog(projectId, entryId);
      setLog('error' in answer ? { text: answer.error, failed: true } : { text: answer.text, failed: false });
    } catch (cause) {
      setLog({ text: errorMessage(cause), failed: true });
    }
  };
  return (
    <>
      <div>
        <button
          type="button"
          id={`mq-log-${entryId}`}
          className="fx-link-btn"
          aria-expanded={log !== null}
          onClick={() => {
            void toggle();
          }}
        >
          {log ? 'Hide the log' : 'Show the log'}
        </button>
      </div>
      {log?.failed ? (
        <div className="fx-error" role="alert">
          {log.text}
        </div>
      ) : null}
      {log && !log.failed ? (
        <pre className="mq-log" tabIndex={0} aria-label={`Output of the check of ${title}`}>
          {log.text}
        </pre>
      ) : null}
    </>
  );
}

function Why({ failure }: Readonly<{ failure: QueueFailure }>): ReactElement {
  return (
    <>
      <div className="ws-card-text">{rejectionText(failure.reason)}</div>
      {failure.failedTest ? (
        <div className="ws-card-text">
          Failed test: <strong>{failure.failedTest}</strong>
        </div>
      ) : null}
      {failure.files.length ? (
        <div className="ws-card-text">
          Files in conflict: <span className="mono">{failure.files.join(', ')}</span>
        </div>
      ) : null}
      {failure.summary ? <div className="ws-card-text muted">{failure.summary}</div> : null}
    </>
  );
}

/** The fixer at work on the commit, or the offer to start one. */
function Fixer({ item, busy, act }: Readonly<Pick<FailureCardProps, 'item' | 'busy' | 'act'>>): ReactElement | null {
  const { id, title, fix } = item;
  if (!fix) return null;
  const { sessionId } = fix;
  return sessionId ? (
    <button type="button" id={`mq-open-fixer-${id}`} className="fx-btn" aria-label={`Open the fixer of ${title}`} onClick={() => openStartedSession(sessionId)}>
      Open the fixer
    </button>
  ) : (
    <button type="button" id={`mq-start-fixer-${id}`} className="fx-btn fx-btn-primary" aria-label={`Start a fixer for ${title}`} disabled={busy} onClick={() => act({ op: 'start-fixer', entryId: id })}>
      Start a fixer
    </button>
  );
}

export interface FailureCardProps extends Pick<RowsProps, 'project'> {
  item: QueueItem & { failure: QueueFailure };
  projectId: string;
  /** The repository of the queue. */
  folder: string | null;
  busy: boolean;
  act: (action: MergeQueueAction) => void;
}

export function FailureCard({ item, projectId, folder, project, busy, act }: Readonly<FailureCardProps>): ReactElement {
  const { id, title, failure, sessionId, fix } = item;
  const withdraw = (): void => act({ op: 'cancel', entryId: id });
  return (
    <li className="ws-card">
      <div className="ws-card-h">
        <span className="ws-card-title">{title}</span>
        <SentBy item={item} project={project} />
      </div>
      <Why failure={failure} />
      <div className="ws-card-text muted">{adviceText(item)}</div>
      {fix ? (
        <div className="ws-card-text" role="note">
          {fixText(fix)}
        </div>
      ) : null}
      {failure.hasLog ? (
        <div className="ws-card-text">
          <Log projectId={projectId} entryId={id} title={title} />
        </div>
      ) : null}
      <div className="ws-card-row">
        <Fixer item={item} busy={busy} act={act} />
        {sessionId ? (
          <button type="button" id={`mq-session-${id}`} className="fx-btn fx-btn-primary" aria-label={`Open the session of ${title}`} onClick={() => openStartedSession(sessionId)}>
            Open session
          </button>
        ) : null}
        {failure.retry ? (
          <button type="button" id={`mq-retry-${id}`} className="fx-btn" aria-label={`Retry ${title}`} disabled={busy} onClick={() => act({ op: 'retry', entryId: id })}>
            Retry
          </button>
        ) : null}
        {item.branch && folder ? <SaveAsTrialButton className="fx-btn" request={{ projectId, folder, head: item.branch, title }} /> : null}
        <button type="button" id={`mq-withdraw-${id}`} className="fx-btn fx-btn-danger" aria-label={`Withdraw ${title}`} disabled={busy} onClick={withdraw}>
          Withdraw
        </button>
      </div>
    </li>
  );
}
