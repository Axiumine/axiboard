// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The main area with no session in it: the latest sessions, each with what it waits for, and the two ways to start.
import type { MouseEvent, ReactElement } from 'react';
import { appValue } from '../../app/shell/state';
import { openSession } from '../../app/shell/open-session';
import { useValue } from '../../state/useStore';
import { useSessionStatusVersion } from '../projects/session-row';
import { showNewProjectDialog } from '../new-project/NewProjectDialog';
import { overviewPanel } from '../overview/panel';
import { selectSession } from '../stopped-session/stopped-session';
import { latestSessions, type Latest } from './latest';

function LatestRow({ latest, filled }: Readonly<{ latest: Latest; filled: boolean }>): ReactElement {
  const { session, action } = latest;
  const show = (): void => void selectSession(session as never);
  return (
    <li className={`start-row is-${latest.state}`}>
      <span className="start-dot" aria-hidden="true" />
      <button type="button" className="start-words" onClick={show}>
        <span className="start-title">{latest.title}</span>
        <span className="start-says">{[latest.project, latest.says].filter(Boolean).join(' · ')}</span>
      </button>
      <button type="button" className={filled ? 'start-action is-filled' : 'start-action'} aria-label={`${action}: ${latest.title}`} onClick={() => (action === 'Resume' ? void openSession(session as never) : show())}>
        {action}
      </button>
    </li>
  );
}

function StartCards(): ReactElement {
  const newSession = (event: MouseEvent<HTMLButtonElement>): void => overviewPanel().showOverviewNewSession(event.currentTarget);
  return (
    <div className="start-cards">
      <button type="button" className="start-card" onClick={newSession}>
        <span className="start-card-title">+ New session</span>
        <span className="start-says">In a project you have. Claude Code, Codex, OpenCode or a terminal.</span>
      </button>
      <button type="button" className="start-card" onClick={() => void showNewProjectDialog()}>
        <span className="start-card-title">+ New project</span>
        <span className="start-says">Attach the folders it works in. They stay where they are.</span>
      </button>
    </div>
  );
}

export function StartPage(): ReactElement {
  // Drawn again when the lists are read, and when what the sessions do changes.
  useValue(appValue('cachedAllProjects'));
  useSessionStatusVersion();
  const latest = latestSessions();
  const first = latest.find(({ action }) => action === 'Answer');
  return (
    <div className="start-page">
      {latest.length ? (
        <>
          <h2 className="start-head">Pick up where you left off</h2>
          <ul className="start-rows">
            {latest.map((one) => (
              <LatestRow key={one.session.sessionId} latest={one} filled={one === first} />
            ))}
          </ul>
        </>
      ) : null}
      <h3 className="start-sub">Start something</h3>
      <StartCards />
    </div>
  );
}
