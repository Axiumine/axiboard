// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions of the period, each opening its timeline from its first action.
import { sessionRow, timelineSearch } from '@axiboard/shared/activity-rows';
import type { ActivityOverview, ActivitySession } from '@axiboard/shared/activity-types';
import { useState, type ReactNode } from 'react';
import { useKeys, useShell } from '../../ui/hooks';
import { List } from '../../ui/list';
import { plainText } from '../../ui/plain-text';
import { Message } from '../../ui/state';
import { VIEW_IDS } from '../links';
import { ActionList } from './actions-list';
import { agentKey } from './filters';
import { useActions } from './use-actions';

const NOTE = 'The tool, what it was aimed at and how it ended: never what it answered. ✓ done, ✗ failed, ⊘ stopped, … no result yet.';

interface TimelineProps {
  readonly projectId: string;
  readonly sessionId: string;
  readonly session: ActivitySession | undefined;
  readonly hasCost: boolean;
  readonly focused: boolean;
  readonly onBack: () => void;
}

/** The session in one line: its title, what it did and what it cost. */
function headline(row: ReturnType<typeof sessionRow> | null): string {
  if (!row) return 'This session is not in the period.';
  return plainText([`${row.title} — ${row.detail}`, row.cost].filter(Boolean).join(' · '));
}

function Timeline({ projectId, sessionId, session, hasCost, focused, onBack }: TimelineProps): ReactNode {
  const { dialogs, navigation } = useShell();
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [agent, setAgent] = useState('');
  const [reading, setReading] = useState(false);
  const from = useActions(projectId, timelineSearch(sessionId, errorsOnly, undefined, agent));
  useKeys(focused, [
    ...(reading ? [] : [{ key: 'escape', label: 'sessions', run: onBack }]),
    { key: 'e', label: errorsOnly ? 'all actions' : 'errors only', run: () => setErrorsOnly(!errorsOnly) },
    { key: 'c', label: 'conversation', run: () => navigation.open(VIEW_IDS.session, { projectId, sessionId }) },
    ...agentKey(dialogs, { agents: from.agents, value: agent, set: setAgent }),
  ]);
  const row = session ? sessionRow(session, hasCost) : null;
  const nothing = errorsOnly ? 'No action of this session failed.' : 'No action was read for this session.';
  return (
    <box flexDirection="column" flexGrow={1}>
      <Message text={headline(row)} tone="accent" />
      <ActionList projectId={projectId} from={from} focused={focused} empty={agent ? 'No action matches.' : nothing} onReading={setReading} />
      <Message text={NOTE} />
    </box>
  );
}

export interface SessionsTabProps {
  readonly projectId: string;
  readonly overview: ActivityOverview;
  readonly focused: boolean;
  readonly openId: string | null;
  readonly onOpen: (sessionId: string | null) => void;
}

export function SessionsTab({ projectId, overview, focused, openId, onOpen }: SessionsTabProps): ReactNode {
  const hasCost = overview.settings.cost;
  if (openId) {
    const session = overview.sessions.find(({ sessionId }) => sessionId === openId);
    return <Timeline projectId={projectId} sessionId={openId} session={session} hasCost={hasCost} focused={focused} onBack={() => onOpen(null)} />;
  }
  return (
    <box flexDirection="column" flexGrow={1}>
      <List
        items={overview.sessions}
        keyOf={(session) => session.sessionId}
        row={(session) => {
          const { title, detail, cost } = sessionRow(session, hasCost);
          return { title: plainText(title), detail: cost ? `${detail} · ${cost}` : detail };
        }}
        focused={focused}
        onOpen={(session) => onOpen(session.sessionId)}
        filterable
        empty="No session did anything in this period."
      />
      {overview.sessions.length >= 100 ? <Message text="The latest hundred sessions of the period." /> : null}
    </box>
  );
}
