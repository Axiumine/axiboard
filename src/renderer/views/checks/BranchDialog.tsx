// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a branch changed that a person should look at: the risky files, the tests that got weaker, with the message for
// the session as a draft, and the proof that a new test failed before.
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { BranchReport } from '../../../common/ipc/agents-checks-api';
import { findingsText } from '../../../common/checks/findings-text';
import { useGlobalEvent } from '../sidebar/owner-document';
import { putInSession } from '../agent-profiles/ask-insert';
import { sessionMap } from '../../app/shell/state';
import { RedProof } from './RedProof';

const FILES_SHOWN = 8;

function Files({ files }: Readonly<{ files: readonly string[] }>): ReactElement {
  const more = files.length - FILES_SHOWN;
  return (
    <ul className="agp-check-files">
      {files.slice(0, FILES_SHOWN).map((file) => (
        <li key={file}>{file}</li>
      ))}
      {more > 0 ? <li className="agp-dim">and {more} more</li> : null}
    </ul>
  );
}

/** The message about the weaker tests: a draft in the session, never sent. OpenCode gets it from the clipboard. */
function Draft({ sessionId, report }: Readonly<{ sessionId: string; report: BranchReport }>): ReactElement | null {
  const [done, setDone] = useState('');
  const text = findingsText(report);
  if (!text) return null;
  const canType = sessionMap().get(sessionId)?.runtime !== 'opencode';
  const copy = async (): Promise<void> => {
    await window.api.writeClipboard(text);
    setDone('Copied.');
  };
  const put = async (): Promise<void> => {
    if (await putInSession(sessionId, (how) => window.api.draftBranchFindings(sessionId, how))) setDone('It is in the prompt, not sent.');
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

interface Props {
  sessionId: string;
  report: BranchReport;
  title: string;
  onClose: () => void;
}

export function BranchDialog({ sessionId, report, title, onClose }: Readonly<Props>): ReactElement {
  useGlobalEvent('document', 'keydown', (event: KeyboardEvent) => {
    if (event.key === 'Escape') onClose();
  });
  return (
    <div className="new-session-overlay">
      <div className="new-session-dialog agp-check-dialog" role="dialog" aria-modal="true" aria-label={title}>
        <h3>{title}</h3>
        <div className="agp-dim">
          Compared with {report.base.ref} ({report.base.commit}), uncommitted changes too. Read with git alone, no model.
        </div>
        {report.isPartial ? <div className="agp-warning">The change is too large to read every line of it.</div> : null}
        {report.risks.map((one) => (
          <div key={one.text} className="agp-check-item">
            <b>{one.text}</b>
            <Files files={one.files} />
          </div>
        ))}
        {report.weakened.length || report.removedTests.length ? (
          <div className="agp-check-item">
            <b>Weaker checks</b>
            <Draft sessionId={sessionId} report={report} />
          </div>
        ) : null}
        {report.testFiles.length ? <RedProof sessionId={sessionId} /> : null}
        <div className="new-session-actions">
          <button type="button" className="new-session-cancel-btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
