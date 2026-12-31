// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Ask an agent button of the header of the session on screen, in Terminal and in Chat, with what a session born from
// Ask offers beside it.
import type { ReactElement } from 'react';
import { sessionMap } from '../../app/shell/state';
import { sessionInFront } from '../../state/claude-accounts';
import { useValue } from '../../state/useStore';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';
import { showAskMenu } from './ask-session-menu';
import { AskReturn } from './AskReturn';
import { QualityBar } from './QualityBar';

export function AskHeader(): ReactElement | null {
  const sessionId = useValue(sessionInFront);
  if (!sessionId || sessionMap().get(sessionId)?.type === 'terminal') return null;
  return (
    <>
      <AskReturn key={sessionId} sessionId={sessionId} />
      <QualityBar key={`quality-${sessionId}`} sessionId={sessionId} />
      <button type="button" className="ws-btn ws-btn--sm agp-ask-btn" title="Ask an agent" onClick={(event) => showAskMenu(sessionId, event.currentTarget)}>
        <Icon svg={PICONS.messages(13)} /> Ask an agent
      </button>
    </>
  );
}
