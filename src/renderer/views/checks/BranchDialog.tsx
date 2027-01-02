// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a branch changed that a person should look at: the risky files, the tests that got weaker, with the message for
// the session as a draft, and the proof that a new test failed before.
import { useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import type { SessionBranchReport } from '../../../common/ipc/agents-checks-api';
import { BRANCH_FILES_SHOWN, BRANCH_PARTIAL, branchComparedText, branchTitle, findingsCount, findingsText } from '../../../../shared/src/agents-quality-checks';
import { useGlobalEvent } from '../sidebar/owner-document';
import { putInSession } from '../agent-profiles/ask-insert';
import { openBranch } from '../git-changes/branch-asked';
import { projectHelpers } from '../projects/helpers-island';
import { sessionMap } from '../../app/shell/state';
import { readReport } from './branch-report';
import { RedProof } from './RedProof';

function Files({ files }: Readonly<{ files: readonly string[] }>): ReactElement {
  const more = files.length - BRANCH_FILES_SHOWN;
  return (
    <ul className="agp-check-files">
      {files.slice(0, BRANCH_FILES_SHOWN).map((file) => (
        <li key={file}>{file}</li>
      ))}
      {more > 0 ? <li className="agp-dim">and {more} more</li> : null}
    </ul>
  );
}

/** The message about the weaker tests: a draft in the session, never sent. OpenCode gets it from the clipboard. */
function Draft({ sessionId, report }: Readonly<{ sessionId: string; report: SessionBranchReport }>): ReactElement {
  const [done, setDone] = useState('');
  const text = findingsText(report);
  const canType = sessionMap().get(sessionId)?.runtime !== 'opencode';
  const copy = async (): Promise<void> => {
    await window.api.writeClipboard(text);
    setDone('Copied.');
  };
  const put = async (): Promise<void> => {
    if (await putInSession(sessionId, (how) => window.api.draftBranchFindings(sessionId, how, report.repository))) setDone('It is in the prompt, not sent.');
  };
  return (
    <>
      <pre className="agp-check-output">{text}</pre>
      <div className="agp-check-buttons">
        {canType ? (
          <button type="button" className="ws-btn ws-btn--sm" onClick={() => void put()}>
            Put in the prompt
          </button>
        ) : null}
        <button type="button" className="ws-btn ws-btn--sm" onClick={() => void copy()}>
          Copy
        </button>
        <span className="agp-dim" role="status">
          {done}
        </span>
      </div>
    </>
  );
}

/** Which repository the report is of, and the others of the session. */
function Repository({ report, onPick }: Readonly<{ report: SessionBranchReport; onPick: (repository: string) => void }>): ReactElement {
  if (report.repositories.length < 2) return <div className="agp-dim">Repository: {report.repository}</div>;
  return (
    <select className="settings-select" aria-label="Repository" value={report.repository} onChange={(event) => onPick(event.target.value)}>
      {report.repositories.map((one) => (
        <option key={one} value={one}>
          {one}
        </option>
      ))}
    </select>
  );
}

/**
 * The report the dialog was opened with, until the one of now is read: what was found then may be fixed, and more may
 * be there. Then that of the repository picked.
 */
function useRepository(sessionId: string, opened: SessionBranchReport) {
  const [report, setReport] = useState(opened);
  const [error, setError] = useState('');
  // How many times one was picked: only the answer to the last one is shown, and none of the first reading after a pick.
  const picks = useRef(0);
  const pick = async (repository: string): Promise<void> => {
    picks.current += 1;
    const mine = picks.current;
    const read = await readReport(sessionId, repository);
    if (mine !== picks.current) return;
    setError(read.error);
    if (read.report) setReport(read.report);
  };
  useEffect(() => {
    let isCurrent = true;
    void readReport(sessionId, opened.repository).then((read) => {
      if (!isCurrent || picks.current) return;
      setError(read.error);
      if (read.report) setReport(read.report);
    });
    return () => {
      isCurrent = false;
    };
  }, [sessionId, opened]);
  return { report, error, pick };
}

/** The Changes show only the folders of a project: the one of a worktree that was not attached has no button. */
function projectWith(sessionId: string, repository: string): string | null {
  const project = projectHelpers().projectForSession(sessionMap().get(sessionId))?.project;
  const isAttached = project?.root === repository || project?.folders?.some((one) => one.path === repository);
  return project && isAttached ? project.id : null;
}

interface Props {
  sessionId: string;
  report: SessionBranchReport;
  onClose: () => void;
}

export function BranchDialog({ sessionId, report: opened, onClose }: Readonly<Props>): ReactElement {
  const { report, error, pick } = useRepository(sessionId, opened);
  const title = branchTitle(findingsCount(report));
  const projectId = projectWith(sessionId, report.repository);
  const see = (id: string): void => {
    onClose();
    void openBranch(id, report.repository);
  };
  useGlobalEvent('document', 'keydown', (event: KeyboardEvent) => {
    if (event.key === 'Escape') onClose();
  });
  return (
    <div className="new-session-overlay">
      <div className="new-session-dialog agp-check-dialog" role="dialog" aria-modal="true" aria-label={title}>
        <h3>{title}</h3>
        <Repository report={report} onPick={(repository) => void pick(repository)} />
        {error ? (
          <div className="session-config-error" role="alert">
            {error}
          </div>
        ) : null}
        <div className="agp-dim">{branchComparedText(report.base)}</div>
        {report.isPartial ? <div className="agp-warning">{BRANCH_PARTIAL}</div> : null}
        {report.risks.map((one) => (
          <div key={one.text} className="agp-check-item">
            <b>{one.text}</b>
            <Files files={one.files} />
          </div>
        ))}
        {report.weakened.length || report.removedTests.length ? (
          <div key={report.repository} className="agp-check-item">
            <b>Weaker checks</b>
            <Draft sessionId={sessionId} report={report} />
          </div>
        ) : null}
        {report.testFiles.length ? <RedProof key={report.repository} sessionId={sessionId} repository={report.repository} /> : null}
        <div className="new-session-actions">
          {projectId === null ? null : (
            <button type="button" className="ws-btn ws-btn--sm agp-check-see" onClick={() => see(projectId)}>
              See the changes
            </button>
          )}
          <button type="button" className="new-session-cancel-btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
